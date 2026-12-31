import { EventEmitter } from 'node:events';
import * as net from 'node:net';
import type { Address, ConnectionState, HowToSend, LogEntry, SendOutcome } from '../shared';
import { visible, type Part } from './wire';

interface Times { answerMs: number; reconnectMs: number; pieceMs: number; lateMs: number }
const TIMES: Times = { answerMs: 30_000, reconnectMs: 2_000, pieceMs: 15, lateMs: 500 };
const MOST_TRIES = 6;
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** One simulated instrument: its connection, and the sending of messages with the answers to them. */
export class SimulatedInstrument extends EventEmitter<{ state: [ConnectionState]; log: [LogEntry]; sending: [boolean] }> {
  state: ConnectionState = 'stopped';
  sending = false;
  private address: Address | null = null;
  private server: net.Server | null = null;
  private socket: net.Socket | null = null;
  private reconnect: NodeJS.Timeout | null = null;
  private lastProblem = '';
  private inbox = '';
  /** When the last EOT was sent. 0 when no late answer to it can come any more. */
  private endedAt = 0;
  private waiting: (() => void) | null = null;
  private readonly times: Times;

  constructor(times: Partial<Times> = {}) {
    super();
    this.times = { ...TIMES, ...times };
  }

  start(address: Address): void {
    this.stop();
    this.address = address;
    this.lastProblem = '';
    this.changeState('waiting');
    if (address.mode === 'client') {
      this.log('info', `Connecting to ${address.host}, port ${address.port}`);
      this.connect(address);
    } else {
      this.listen(address);
    }
  }

  stop(): void {
    if (!this.address) return;
    this.address = null;
    if (this.reconnect) clearTimeout(this.reconnect);
    this.server?.close();
    this.server = null;
    this.drop();
    this.log('info', 'Stopped');
    this.changeState('stopped');
  }

  private listen(address: Address): void {
    const server = net.createServer(socket => {
      if (this.socket) this.log('info', 'A new connection replaces the one before');
      this.drop();
      this.use(socket, `Connected with ${socket.remoteAddress?.replace('::ffff:', '')}`);
    });
    this.server = server;
    server.on('error', (error: NodeJS.ErrnoException) => {
      if (this.server !== server) return;
      this.log('problem', error.code === 'EADDRINUSE' ? `Port ${address.port} is used by another program or instrument`
        : `Cannot wait for connections: ${error.message}`);
      this.server = null;
      this.address = null;
      this.changeState('stopped');
    });
    server.listen(address.port, address.host, () => this.log('info', `Waiting for the LIS on port ${address.port}`));
  }

  private connect(address: Address): void {
    const socket = net.connect(address.port, address.host);
    this.socket = socket;
    socket.once('connect', () => this.use(socket, `Connected to ${address.host}, port ${address.port}`));
    socket.on('error', (error: NodeJS.ErrnoException) => {
      const text = error.code === 'ECONNREFUSED' ? 'No program answers on this address and port. The simulator tries again.' : error.message;
      // The same reason again and again tells nothing new
      if (this.socket === socket && text !== this.lastProblem) this.log('problem', text);
      this.lastProblem = text;
    });
    socket.once('close', () => {
      if (this.socket !== socket || this.address !== address) return;
      this.socket = null;
      this.reconnect = setTimeout(() => this.connect(address), this.times.reconnectMs);
    });
  }

  private use(socket: net.Socket, text: string): void {
    this.socket = socket;
    this.lastProblem = '';
    this.inbox = '';
    this.endedAt = 0;
    socket.setNoDelay(true);
    socket.on('data', data => {
      this.log('received', visible(data));
      this.inbox += data.toString('latin1');
      this.waiting?.();
    });
    if (this.address?.mode === 'server') socket.on('error', () => { /* 'close' follows */ });
    socket.once('close', () => {
      if (this.state === 'connected' && (this.socket === socket || this.socket === null)) {
        this.socket = null;
        this.log('info', 'The connection is closed');
        this.changeState('waiting');
      }
      this.waiting?.();
    });
    this.log('ok', text);
    this.changeState('connected');
  }

  private drop(): void {
    const socket = this.socket;
    this.socket = null;
    socket?.destroy();
    this.waiting?.();
  }

  async send(parts: Part[], how: HowToSend = 'normal'): Promise<SendOutcome> {
    if (this.sending) return { ok: false, text: 'The message before is not finished yet.' };
    const socket = this.socket;
    if (this.state !== 'connected' || !socket) return { ok: false, text: 'The instrument is not connected.' };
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
        this.log('info', 'The LIS refused this part (NAK). The simulator sends it again.');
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
    this.log('sent', visible(bytes));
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

  private log(kind: LogEntry['kind'], text: string): void {
    this.emit('log', { at: Date.now(), kind, text });
  }

  private changeState(state: ConnectionState): void {
    if (this.state === state) return;
    this.state = state;
    this.emit('state', state);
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
