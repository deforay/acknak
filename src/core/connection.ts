import { EventEmitter } from 'node:events';
import * as net from 'node:net';
import type { Address, ConnectionState, LogEntry, Protocol } from '../shared';
import { stepOf } from './steps';
import { visible } from './wire';

interface Events { state: [ConnectionState]; log: [LogEntry]; sending: [boolean]; message: [string] }

/** One end of a connection. It connects, or waits for the other side, and comes back after a break. */
export abstract class Connection extends EventEmitter<Events> {
  state: ConnectionState = 'stopped';
  /** What the program on the other side is */
  protected abstract readonly other: 'LIS' | 'analyzer';
  protected socket: net.Socket | null = null;
  private address: Address | null = null;
  private server: net.Server | null = null;
  private reconnect: NodeJS.Timeout | null = null;
  private lastProblem = '';

  constructor(private readonly reconnectMs: number) {
    super();
  }

  /** A new connection starts. Nothing of the one before may stay. */
  protected abstract opened(): void;
  protected abstract received(data: Buffer, socket: net.Socket): void;
  /** The connection closed, or another one replaces it. */
  protected abstract ended(): void;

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
      this.log('problem', error.code === 'EADDRINUSE' ? `Port ${address.port} is used by another program or connection`
        : `Cannot wait for connections: ${error.message}`);
      this.server = null;
      this.address = null;
      this.changeState('stopped');
    });
    server.listen(address.port, address.host, () => this.log('info', `Waiting for the ${this.other} on port ${address.port}`));
  }

  private connect(address: Address): void {
    const socket = net.connect(address.port, address.host);
    this.socket = socket;
    socket.once('connect', () => this.use(socket, `Connected to ${address.host}, port ${address.port}`));
    socket.on('error', (error: NodeJS.ErrnoException) => {
      const text = error.code === 'ECONNREFUSED' ? 'No program answers on this address and port. AckNak tries again.' : error.message;
      // The same reason again and again tells nothing new
      if (this.socket === socket && text !== this.lastProblem) this.log('problem', text);
      this.lastProblem = text;
    });
    socket.once('close', () => {
      if (this.socket !== socket || this.address !== address) return;
      this.socket = null;
      this.reconnect = setTimeout(() => this.connect(address), this.reconnectMs);
    });
  }

  private use(socket: net.Socket, text: string): void {
    this.socket = socket;
    this.lastProblem = '';
    this.opened();
    socket.setNoDelay(true);
    socket.on('data', data => {
      this.log('received', visible(data), stepOf(data));
      this.received(data, socket);
    });
    if (this.address?.mode === 'server') socket.on('error', () => { /* 'close' follows */ });
    socket.once('close', () => {
      if (this.state === 'connected' && (this.socket === socket || this.socket === null)) {
        this.socket = null;
        this.log('info', 'The connection is closed');
        this.changeState('waiting');
      }
      this.ended();
    });
    this.log('info', text);
    this.changeState('connected');
  }

  protected drop(): void {
    const socket = this.socket;
    this.socket = null;
    socket?.destroy();
    this.ended();
  }

  protected log(kind: LogEntry['kind'], text: string, step = '', suggested?: Protocol): void {
    this.emit('log', { at: Date.now(), kind, text, ...(step ? { step } : {}), ...(suggested ? { suggested } : {}) });
  }

  private changeState(state: ConnectionState): void {
    if (this.state === state) return;
    this.state = state;
    this.emit('state', state);
  }
}
