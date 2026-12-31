import type * as net from 'node:net';
import type { ConnectionState, HowToSend, SendOutcome } from '../shared';
import { Receiver } from './receiver';
import { stepOf } from './steps';
import { checksum, visible, type Part } from './wire';

interface Times {
  answerMs: number;
  reconnectMs: number;
  pieceMs: number;
  /** The host answers this late on purpose */
  lateMs: number;
  /** An answer to EOT gets this long to come */
  settleMs: number;
  /** Both sides asked for the line. The analyzer asks again after this time. */
  againMs: number;
}
const TIMES: Times = { answerMs: 30_000, reconnectMs: 2_000, pieceMs: 15, lateMs: 5_000, settleMs: 500, againMs: 1_000 };
const MOST_TRIES = 6;
/** An ASTM answer is one character */
const LONGEST_ANSWER = 256 * 1024;
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Thrown when the other side asked for the line at the same moment, and gets it. */
class LineTaken extends Error {}

/** Both halves of a connection: receives messages, sends messages, and waits for the answers to them. */
export abstract class Exchange extends Receiver {
  sending = false;
  /** AckNak has the line, so what comes now is an answer. */
  private speaking = false;
  private inboxOfAnswers = '';
  /** When the last EOT was sent. 0 when no late answer to it can come any more. */
  private endedAt = 0;
  private waiting: (() => void) | null = null;
  private readonly times: Times;

  constructor(times: Partial<Times> = {}) {
    const all = { ...TIMES, ...times };
    super(all.reconnectMs, all.lateMs);
    this.times = all;
  }

  protected opened(): void {
    super.opened();
    this.inboxOfAnswers = '';
    this.endedAt = 0;
  }

  /** An answer that nobody waits for came too late, and does not count. */
  protected answered(text: string): void {
    if (!this.speaking) return;
    this.inboxOfAnswers += `${text}\x1c`;
    this.waiting?.();
  }

  protected received(data: Buffer, socket: net.Socket): void {
    if (this.protocol === 'hl7') {
      super.received(data, socket);
      return;
    }
    const text = data.toString('latin1');
    if (!this.speaking && !/^[\x06\x15]+$/.test(text)) {
      super.received(data, socket);
      return;
    }
    // An answer to nothing. Only a late answer to EOT still counts.
    if (!this.speaking && !this.endedAt) return;
    this.inboxOfAnswers += text;
    if (this.inboxOfAnswers.length > LONGEST_ANSWER) {
      this.log('problem', `The answer of the ${this.other} is too long. AckNak closes the connection.`);
      this.inboxOfAnswers = '';
      socket.destroy();
      return;
    }
    this.waiting?.();
  }

  protected ended(): void {
    super.ended();
    this.waiting?.();
  }

  /** `waits`: the message before may finish first. Without it, a second message is refused. */
  async send(parts: Part[], how: HowToSend = 'normal', waits = false): Promise<SendOutcome> {
    while (waits && this.sending) await pause(20);
    if (this.sending) return { ok: false, text: 'The message before is not finished yet.' };
    const socket = this.socket;
    if (this.state !== 'connected' || !socket) return { ok: false, text: `The ${this.self} is not connected.` };
    if (parts.length === 0) return { ok: false, text: 'The message is empty.' };
    this.sending = true;
    this.emit('sending', true);
    let outcome: SendOutcome;
    try {
      outcome = await this.takeLine(socket, () => how === 'stop' ? this.stopInTheMiddle(socket, parts) : this.sendAll(socket, parts, how));
      if (how === 'twice' && outcome.ok) outcome = await this.takeLine(socket, () => this.sendAll(socket, parts, how));
    } catch (error) {
      outcome = { ok: false, text: error instanceof Error ? error.message : String(error) };
    }
    this.sending = false;
    // A person who switches the connection off in the middle made no fault
    this.log(outcome.ok ? 'ok' : (this.state as ConnectionState) === 'stopped' ? 'info' : 'problem', outcome.text);
    this.emit('sending', false);
    return outcome;
  }

  /** Sends when the other side does not. After a tie, a host lets the analyzer go first, as the standard asks. */
  private async takeLine(socket: net.Socket, work: () => Promise<SendOutcome>): Promise<SendOutcome> {
    for (;;) {
      await this.until(() => !this.receiving, socket);
      const turns = this.turns;
      this.speaking = true;
      try {
        return await work();
      } catch (error) {
        if (!(error instanceof LineTaken)) throw error;
        this.log('info', 'Both sides want to send. The analyzer goes first.');
      } finally {
        this.speaking = false;
        // The other side can start before this side sees that it finished
        const next = this.inboxOfAnswers.indexOf('\x05');
        if (next !== -1 && !socket.destroyed && this.socket === socket) super.received(Buffer.from(this.inboxOfAnswers.slice(next), 'latin1'), socket);
        this.inboxOfAnswers = '';
      }
      await this.until(() => this.turns > turns, socket);
    }
  }

  private async until(done: () => boolean, socket: net.Socket): Promise<void> {
    for (const start = Date.now(); !done(); await pause(10)) {
      if (socket.destroyed) throw new Error('The connection closed before the message was sent.');
      if (Date.now() - start > this.times.answerMs) throw new Error(`The ${this.other} did not finish its own message in ${this.times.answerMs / 1000} seconds.`);
    }
  }

  private async sendAll(socket: net.Socket, parts: Part[], how: HowToSend): Promise<SendOutcome> {
    let damage = how === 'checksum' ? wrongChecksum : how === 'number' ? wrongNumber : null;
    const what = how === 'number' ? 'frame number' : 'checksum';
    let accepted = 0;
    let answers = 0;
    if (damage && !parts.some(part => damage?.(part))) return { ok: false, text: `This message has no ${what}.` };
    for (const part of parts) {
      for (let attempt = 1; ; attempt++) {
        const wrong = damage?.(part);
        if (wrong) {
          damage = null;
          this.log('info', `The next frame has a wrong ${what} on purpose`);
        }
        await this.lateAnswer();
        const asks = part.bytes.length === 1 && part.bytes[0] === 5;
        // The other side asked for the line in the moment before
        this.inboxOfAnswers = asks && this.inboxOfAnswers.includes('\x05') ? '\x05' : '';
        await this.write(socket, wrong ?? part.bytes, how === 'pieces');
        if (part.bytes.length === 1 && part.bytes[0] === 4) this.endedAt = Date.now();
        if (part.answer === 'none') break;
        answers++;
        const answer = await this.nextAnswer(socket, asks ? 'line' : part.answer);
        if (part.answer === 'hl7') {
          const problem = this.problemWithAnswer(answer, part.id);
          if (problem) return { ok: false, text: problem };
          if (/^ORC\WUA\b/m.test(answer)) this.log('problem', `The ${this.other} cannot do all of the tests (UA).`);
          accepted++;
          break;
        }
        if (wrong && answer === '\x06') return { ok: false, text: `The ${this.other} accepted a frame with a wrong ${what}.` };
        if (answer === '\x06') break;
        if (answer === '\x05') {
          if (this.self === 'host') throw new LineTaken();
          if (attempt === MOST_TRIES) return this.giveUp(socket, 'The LIS also wants to send, and does not let the analyzer go first.');
          this.log('info', 'Both sides want to send. The analyzer asks again.');
          await pause(this.times.againMs);
          continue;
        }
        if (answer === '\x04') return this.giveUp(socket, `The ${this.other} stopped the transmission (EOT).`);
        if (attempt === MOST_TRIES) return this.giveUp(socket, `The ${this.other} refused the same part ${MOST_TRIES} times (NAK).`);
        this.log('info', `The ${this.other} refused this part (NAK). AckNak sends it again.`);
      }
    }
    if (answers === 0) return { ok: true, text: 'Sent. This text needs no answer.' };
    if (accepted) return { ok: true, text: `The ${this.other} accepted ${accepted === 1 ? 'the message' : `all ${accepted} messages`}.` };
    return { ok: true, text: `The ${this.other} accepted all parts of the message.` };
  }

  private async giveUp(socket: net.Socket, text: string): Promise<SendOutcome> {
    await this.write(socket, Buffer.from([4]), false);
    return { ok: false, text };
  }

  /** Closes the connection when half of the message is sent, as after a power cut. */
  private async stopInTheMiddle(socket: net.Socket, parts: Part[]): Promise<SendOutcome> {
    const half = Math.floor(parts.length / 2);
    await this.lateAnswer();
    for (const part of parts.slice(0, half)) {
      this.inboxOfAnswers = '';
      await this.write(socket, part.bytes, false);
      if (part.answer !== 'none') await this.nextAnswer(socket, part.answer);
    }
    await this.write(socket, parts[half].bytes.subarray(0, Math.ceil(parts[half].bytes.length / 2)), false);
    await pause(100);
    // Ready for the next message only when the connection is really closed
    const closed = new Promise(resolve => socket.once('close', resolve));
    socket.destroy();
    await closed;
    return { ok: true, text: 'The connection was closed in the middle of the message, on purpose.' };
  }

  private async write(socket: net.Socket, bytes: Buffer, inPieces: boolean): Promise<void> {
    if (socket.destroyed) throw new Error('The connection closed before the message was complete.');
    this.log('sent', visible(bytes), stepOf(bytes));
    const size = inPieces ? Math.max(1, Math.ceil(bytes.length / 20)) : bytes.length;
    for (let start = 0; start < bytes.length; start += size) {
      if (socket.destroyed) throw new Error('The connection closed before the message was complete.');
      socket.write(bytes.subarray(start, start + size));
      if (inPieces) await pause(this.times.pieceMs);
    }
  }

  /**
   * Some programs also answer EOT, although the standard does not ask for it.
   * That answer must not count for the next part, so it gets a moment to come.
   */
  private async lateAnswer(): Promise<void> {
    while (this.endedAt && !this.inboxOfAnswers && Date.now() - this.endedAt < this.times.settleMs) await pause(5);
    this.endedAt = 0;
  }

  /** The next answer: one control character for ASTM, one whole block for HL7. After ENQ, it can be an ENQ of the other side. */
  private nextAnswer(socket: net.Socket, kind: 'astm' | 'hl7' | 'line'): Promise<string> {
    return new Promise((resolve, reject) => {
      const finish = (action: () => void) => {
        clearTimeout(timer);
        this.waiting = null;
        action();
      };
      const look = () => {
        const end = this.inboxOfAnswers.search(kind === 'hl7' ? /\x1c/ : kind === 'line' ? /[\x04-\x06\x15]/ : /[\x04\x06\x15]/);
        if (end !== -1) {
          const found = kind === 'hl7' ? this.inboxOfAnswers.slice(0, end) : this.inboxOfAnswers[end];
          this.inboxOfAnswers = this.inboxOfAnswers.slice(end + 1);
          finish(() => resolve(found));
        } else if (socket.destroyed || this.socket !== socket) {
          finish(() => reject(new Error(`The connection closed before the ${this.other} answered.`)));
        }
      };
      const timer = setTimeout(() => finish(() => reject(new Error(`The ${this.other} did not answer in ${this.times.answerMs / 1000} seconds.`))), this.times.answerMs);
      this.waiting = look;
      look();
    });
  }

  private problemWithAnswer(answer: string, id?: string): string | null {
    const segment = answer.split(/[\r\n]+/).find(line => line.startsWith('MSA'));
    if (!segment) return `The answer of the ${this.other} has no MSA segment.`;
    const [, code, answered] = segment.split(segment[3]);
    if (code !== 'AA' && code !== 'CA') return `The ${this.other} did not accept the message (${code}).`;
    if (id && answered !== id) return `The answer is for another message: ${answered || 'no ID'} and not ${id}.`;
    return null;
  }
}

/** The same frame with a wrong checksum, or null for a part without a checksum. */
function wrongChecksum(part: Part): Buffer | null {
  const text = part.bytes.toString('latin1');
  const found = /^(\x02[^]*[\x03\x17])([0-9A-Fa-f]{2})(\r?\n?)$/.exec(text);
  return found && Buffer.from(found[1] + (found[2] === '00' ? '01' : '00') + found[3], 'latin1');
}

/** The same frame with a number that does not come next, or null for a part that is no frame. */
function wrongNumber(part: Part): Buffer | null {
  const found = /^\x02([0-7])([^]*[\x03\x17])([0-9A-Fa-f]{2})?(\r?\n?)$/.exec(part.bytes.toString('latin1'));
  if (!found) return null;
  const counted = Buffer.from((Number(found[1]) + 3) % 8 + found[2], 'latin1');
  return Buffer.concat([Buffer.from([2]), counted, Buffer.from((found[3] ? checksum(counted) : '') + found[4])]);
}
