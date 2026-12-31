import type * as net from 'node:net';
import type { HowToAnswer, Protocol } from '../shared';
import { Connection } from './connection';
import { stepOf } from './steps';
import { checksum, linesOf, stampOf, visible } from './wire';

const LARGEST_MESSAGE = 10 * 1024 * 1024;
const [EOT, ENQ, ACK, NAK] = ['\x04', '\x05', '\x06', '\x15'];

/** The receiving half: takes messages, checks them, and answers them. */
export abstract class Receiver extends Connection {
  protocol: Protocol = 'hl7';
  /** What AckNak is on this connection */
  protected abstract readonly self: 'host' | 'analyzer';
  /** The other side has the line: ENQ came, and EOT did not come yet. */
  protected receiving = false;
  /** How many times the other side took the line and gave it back */
  protected turns = 0;
  private how: HowToAnswer = 'normal';
  private inbox = '';
  /** The text in the inbox started a message or a frame, and its end did not come yet. */
  private isOpen = false;
  private message = '';
  private lastFrame = '';
  private frameNumber = 0;
  private refused = false;
  private told = false;
  /** Answers go out in the order the parts came, also when they are late. */
  private answers: Promise<void> = Promise.resolve();

  constructor(reconnectMs: number, private readonly lateMs: number) {
    super(reconnectMs);
  }

  /** A complete message came, and it was accepted. */
  protected abstract finished(text: string): void;

  set answer(how: HowToAnswer) {
    if (how !== this.how) this.refused = false;
    this.how = how;
  }

  protected opened(): void {
    this.inbox = this.message = this.lastFrame = '';
    this.refused = this.told = this.receiving = false;
    this.answers = Promise.resolve();
  }

  protected ended(): void {
    if (this.message || /[\x02\x0b]/.test(this.inbox)) this.log('problem', 'The connection closed in the middle of a message. The unfinished message is dropped.');
    this.inbox = this.message = this.lastFrame = '';
    this.receiving = false;
  }

  protected received(data: Buffer, socket: net.Socket): void {
    const text = data.toString('latin1');
    const goesOn = this.isOpen && this.inbox !== '' && !/[\x02-\x05\x17\x1c]/.test(text);
    this.inbox += text;
    // Before the text is read, because reading a very long text takes time
    if (this.inbox.length > LARGEST_MESSAGE) {
      this.tooLong(socket);
      return;
    }
    // The middle of a long message. Reading all of it again for each piece takes too much time.
    if (goesOn) return;
    if (this.protocol === 'hl7') this.readHl7(socket); else this.readAstm(socket);
    this.isOpen = /^(?:\x0b|\x02[^\x03\x17]*$)/.test(this.inbox);
  }

  private tooLong(socket: net.Socket): void {
    this.log('problem', 'The message is longer than 10 MB. AckNak closes the connection.');
    this.inbox = this.message = '';
    socket.destroy();
  }

  // ---- HL7 ----

  private readHl7(socket: net.Socket): void {
    if (this.inbox.includes(ENQ)) this.tell(`This looks like ASTM, but this ${this.self} uses HL7.`, 'astm-checksum');
    for (let end; (end = this.inbox.indexOf('\x1c')) !== -1;) {
      const block = this.inbox.slice(0, end);
      this.inbox = this.inbox.slice(end + (this.inbox[end + 1] === '\r' ? 2 : 1));
      const start = block.lastIndexOf('\x0b');
      if (start === -1) {
        this.tell(`This text came without the start character VT, so the ${this.self} does not read it.`);
        continue;
      }
      if (block.indexOf('\x0b') !== start) this.log('problem', 'A message has no end. It is dropped, and the next one is read.');
      const text = readable(block.slice(start + 1));
      const header = linesOf(text)[0] ?? '';
      const separator = header.startsWith('MSH') ? header[3] : '';
      const refuse = !separator || this.refusesNow();
      if (!separator) this.log('problem', 'The message does not start with MSH.');
      const fields = separator ? header.split(separator) : [];
      const s = separator || '|';
      const [, event, structure] = (fields[8] ?? '').split(header[4]);
      const reason = separator ? 'Refused on purpose' : 'The message does not start with MSH';
      const answer = [
        ['MSH', fields[1] ?? '^~\\&', 'ACKNAK', '', fields[2] ?? '', fields[3] ?? '', stampOf(new Date()), '', ['ACK', ...(event ? [event] : []), ...(event && structure ? ['ACK'] : [])].join(header[4]), `ACK${Date.now()}`, fields[10] || 'P', fields[11] || '2.5.1'].join(s),
        ['MSA', refuse ? 'AR' : 'AA', fields[9] ?? '', ...(refuse ? [reason] : [])].join(s)
      ].join('\r');
      if (this.closesNow(socket)) return;
      this.reply(socket, Buffer.from(`\x0b${answer}\r\x1c\r`), () => this.finish(text, refuse));
    }
    // Line ends between two messages are no text
    if (!this.inbox.includes('\x0b') && /[A-Za-z]/.test(this.inbox)) this.tell(`This text came without the start character VT, so the ${this.self} does not read it.`);
  }

  // ---- ASTM ----

  private readAstm(socket: net.Socket): void {
    const withChecksum = this.protocol === 'astm-checksum';
    if (this.inbox.includes('\x0b')) this.tell(`This looks like HL7, but this ${this.self} uses ASTM.`, 'hl7');
    while (this.inbox) {
      const first = this.inbox[0];
      if (first === ENQ) {
        this.take(1);
        this.message = this.lastFrame = '';
        this.receiving = true;
        this.frameNumber = 0;
        this.reply(socket, Buffer.from(ACK, 'latin1'));
      } else if (first === EOT) {
        this.take(1);
        const text = readable(this.message);
        this.message = this.lastFrame = '';
        if (this.receiving) this.turns++;
        this.receiving = false;
        if (text.trim()) void this.answers.then(() => this.finish(text, false));
      } else if (first === '\x02') {
        const end = this.inbox.search(/[\x03\x17]/);
        // The next ENQ, STX or EOT can only come when this frame was cut off
        const cut = this.inbox.slice(1, end === -1 ? undefined : end).search(/[\x02\x04\x05]/);
        if (cut !== -1) {
          this.log('problem', 'A frame has no end. It is dropped.');
          this.take(cut + 1);
          continue;
        }
        if (end === -1 || (withChecksum && this.inbox.length < end + 3)) return;
        const frame = this.inbox.slice(0, end + 1);
        const received = withChecksum ? this.inbox.slice(end + 1, end + 3) : '';
        this.take(end + 1 + received.length);
        if (this.closesNow(socket)) return;
        this.readFrame(socket, frame, received);
      } else {
        // Line ends after a frame, answers to nothing, or text without a frame
        const next = this.inbox.slice(1).search(/[\x02\x04\x05]/);
        const text = this.inbox.slice(0, next === -1 ? undefined : next + 1);
        this.take(text.length);
        if (/[A-Z]\|/.test(text)) this.tell(`This text came without a frame (STX to ETX), so the ${this.self} does not read it.`);
      }
    }
  }

  private readFrame(socket: net.Socket, frame: string, received: string): void {
    const expected = checksum(Buffer.from(frame.slice(1), 'latin1'));
    if (received && received.toUpperCase() !== expected) {
      this.log('problem', `The checksum is ${visible(Buffer.from(received, 'latin1'))}, but ${expected} is correct.`);
      this.reply(socket, Buffer.from(NAK, 'latin1'));
      return;
    }
    // A frame that comes again, because its answer was lost, counts one time
    const again = frame === this.lastFrame;
    const next = (this.frameNumber + 1) % 8;
    if (this.receiving && !again && frame[1] !== String(next)) {
      this.log('problem', `The frame number is ${visible(Buffer.from(frame[1], 'latin1'))}, but ${next} is correct.`);
      this.reply(socket, Buffer.from(NAK, 'latin1'));
      return;
    }
    if (this.refusesNow()) {
      this.reply(socket, Buffer.from(NAK, 'latin1'));
      return;
    }
    if (!again) {
      this.message += frame.slice(2, -1);
      this.frameNumber = next;
    }
    if (this.message.length > LARGEST_MESSAGE) {
      this.tooLong(socket);
      return;
    }
    this.lastFrame = frame;
    this.reply(socket, Buffer.from(ACK, 'latin1'));
  }

  // ---- Answers ----

  private take(count: number): void {
    this.inbox = this.inbox.slice(count);
  }

  private refusesNow(): boolean {
    if (this.how === 'refuse') return true;
    if (this.how !== 'refuse-once' || this.refused) return false;
    this.refused = true;
    return true;
  }

  private closesNow(socket: net.Socket): boolean {
    if (this.how !== 'close') return false;
    this.log('info', `The ${this.self} closes the connection on purpose`);
    this.inbox = this.message = '';
    socket.destroy();
    return true;
  }

  private reply(socket: net.Socket, bytes: Buffer, after?: () => void): void {
    const how = this.how;
    this.answers = this.answers.then(async () => {
      if (how === 'late') {
        this.log('info', `The answer comes ${this.lateMs / 1000} seconds late on purpose`);
        await new Promise(resolve => setTimeout(resolve, this.lateMs));
      }
      if (this.socket !== socket || socket.destroyed) return;
      if (how === 'silent') this.log('info', `The ${this.self} does not answer on purpose`);
      else {
        this.log('sent', visible(bytes), stepOf(bytes));
        socket.write(bytes);
      }
      after?.();
    });
  }

  private finish(text: string, refused: boolean): void {
    if (refused) {
      this.log('problem', `The ${this.self} refused the message.`);
      return;
    }
    // The next message can be refused one time again
    this.refused = false;
    this.finished(text);
  }

  /** The same problem again and again tells nothing new. */
  private tell(problem: string, suggested?: Protocol): void {
    // The type of an analyzer decides its protocol, so only a host can change it
    if (!this.told) this.log('problem', problem, '', this.self === 'host' ? suggested : undefined);
    this.told = true;
  }
}

/** Received bytes as text with one record on each line. */
function readable(latin1: string): string {
  const bytes = Buffer.from(latin1, 'latin1');
  const text = bytes.toString('utf8');
  return (text.includes('\uFFFD') ? latin1 : text).replace(/\r\n?/g, '\n').trim();
}
