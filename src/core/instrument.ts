import type * as net from 'node:net';
import type { HowToSend, SendOutcome } from '../shared';
import { Connection } from './connection';
import { stepOf } from './steps';
import { visible, type Part } from './wire';

interface Times { answerMs: number; reconnectMs: number; pieceMs: number; lateMs: number }
const TIMES: Times = { answerMs: 30_000, reconnectMs: 2_000, pieceMs: 15, lateMs: 500 };
const MOST_TRIES = 6;
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** AckNak as analyzer: sends messages, and waits for the answers to them. */
export class SimulatedInstrument extends Connection {
  sending = false;
  protected readonly other = 'LIS';
  private inbox = '';
  /** When the last EOT was sent. 0 when no late answer to it can come any more. */
  private endedAt = 0;
  private waiting: (() => void) | null = null;
  private readonly times: Times;

  constructor(times: Partial<Times> = {}) {
    super(times.reconnectMs ?? TIMES.reconnectMs);
    this.times = { ...TIMES, ...times };
  }

  protected opened(): void {
    this.inbox = '';
    this.endedAt = 0;
  }

  protected received(data: Buffer): void {
    this.inbox += data.toString('latin1');
    this.waiting?.();
  }

  protected ended(): void {
    this.waiting?.();
  }

  async send(parts: Part[], how: HowToSend = 'normal'): Promise<SendOutcome> {
    if (this.sending) return { ok: false, text: 'The message before is not finished yet.' };
    const socket = this.socket;
    if (this.state !== 'connected' || !socket) return { ok: false, text: 'The analyzer is not connected.' };
    if (parts.length === 0) return { ok: false, text: 'The message is empty.' };
    this.sending = true;
    this.emit('sending', true);
    let outcome: SendOutcome;
    try {
      outcome = how === 'stop' ? await this.stopInTheMiddle(socket, parts) : await this.sendAll(socket, parts, how);
      if (how === 'twice' && outcome.ok) outcome = await this.sendAll(socket, parts, how);
    } catch (error) {
      outcome = { ok: false, text: error instanceof Error ? error.message : String(error) };
    }
    this.sending = false;
    this.log(outcome.ok ? 'ok' : 'problem', outcome.text);
    this.emit('sending', false);
    return outcome;
  }

  private async sendAll(socket: net.Socket, parts: Part[], how: HowToSend): Promise<SendOutcome> {
    let damage = how === 'checksum';
    let accepted = 0;
    let answers = 0;
    if (damage && !parts.some(part => damaged(part))) return { ok: false, text: 'Only ASTM frames with a checksum can have a wrong checksum.' };
    for (const part of parts) {
      for (let attempt = 1; ; attempt++) {
        const wrong = damage ? damaged(part) : null;
        if (wrong) {
          damage = false;
          this.log('info', 'The next frame has a wrong checksum on purpose');
        }
        await this.lateAnswer();
        this.inbox = '';
        await this.write(socket, wrong ?? part.bytes, how === 'pieces');
        if (part.bytes.length === 1 && part.bytes[0] === 4) this.endedAt = Date.now();
        if (part.answer === 'none') break;
        answers++;
        const answer = await this.answer(socket, part.answer);
        if (part.answer === 'hl7') {
          const problem = problemWithAnswer(answer, part.id);
          if (problem) return { ok: false, text: problem };
          accepted++;
          break;
        }
        if (wrong && answer === '\x06') return { ok: false, text: 'The LIS accepted a frame with a wrong checksum.' };
        if (answer === '\x06') break;
        if (answer === '\x04') return this.giveUp(socket, 'The LIS stopped the transmission (EOT).');
        if (attempt === MOST_TRIES) return this.giveUp(socket, `The LIS refused the same part ${MOST_TRIES} times (NAK).`);
        this.log('info', 'The LIS refused this part (NAK). AckNak sends it again.');
      }
    }
    if (answers === 0) return { ok: true, text: 'Sent. This text needs no answer.' };
    if (accepted) return { ok: true, text: accepted === 1 ? 'The LIS accepted the message.' : `The LIS accepted all ${accepted} messages.` };
    return { ok: true, text: 'The LIS accepted all parts of the message.' };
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
      this.inbox = '';
      await this.write(socket, part.bytes, false);
      if (part.answer !== 'none') await this.answer(socket, part.answer);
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
    while (this.endedAt && !this.inbox && Date.now() - this.endedAt < this.times.lateMs) await pause(5);
    this.endedAt = 0;
  }

  /** The next answer: one control character for ASTM, one whole block for HL7. */
  private answer(socket: net.Socket, kind: 'astm' | 'hl7'): Promise<string> {
    return new Promise((resolve, reject) => {
      const finish = (action: () => void) => {
        clearTimeout(timer);
        this.waiting = null;
        action();
      };
      const look = () => {
        const found = (kind === 'astm' ? /[\x04\x06\x15]/ : /\x0b?([^\x1c]*)\x1c\r?/).exec(this.inbox);
        if (found) {
          this.inbox = this.inbox.slice(found.index + found[0].length);
          finish(() => resolve(kind === 'astm' ? found[0] : found[1]));
        } else if (socket.destroyed || this.socket !== socket) {
          finish(() => reject(new Error('The connection closed before the LIS answered.')));
        }
      };
      const timer = setTimeout(() => finish(() => reject(new Error(`The LIS did not answer in ${this.times.answerMs / 1000} seconds.`))), this.times.answerMs);
      this.waiting = look;
      look();
    });
  }
}

/** The same frame with a wrong checksum, or null for a part without a checksum. */
function damaged(part: Part): Buffer | null {
  const text = part.bytes.toString('latin1');
  const found = /^(\x02[^]*[\x03\x17])([0-9A-Fa-f]{2})(\r?\n?)$/.exec(text);
  return found && Buffer.from(found[1] + (found[2] === '00' ? '01' : '00') + found[3], 'latin1');
}

function problemWithAnswer(answer: string, id?: string): string | null {
  const segment = answer.split(/[\r\n]+/).find(line => line.startsWith('MSA'));
  if (!segment) return 'The answer of the LIS has no MSA segment.';
  const [, code, answered] = segment.split(segment[3]);
  if (code !== 'AA' && code !== 'CA') return `The LIS did not accept the message (${code}).`;
  if (id && answered !== id) return `The answer is for another message: ${answered || 'no ID'} and not ${id}.`;
  return null;
}
