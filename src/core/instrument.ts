import type * as net from 'node:net';
import { Exchange } from './exchange';
import { orderedIn, shortList } from './orders';

/** AckNak as analyzer: sends results, asks for test orders, and receives them. */
export class SimulatedInstrument extends Exchange {
  protected readonly self = 'analyzer';
  protected readonly other = 'LIS';

  protected received(data: Buffer, socket: net.Socket): void {
    // With HL7, a late answer to a message must not get an answer itself
    if (this.protocol !== 'hl7' || this.sending) super.received(data, socket);
  }

  protected finished(text: string): void {
    const orders = orderedIn(text);
    if (orders.length) this.log('ok', `The analyzer received orders: ${shortList(orders.map(({ sampleId, tests }) => `${sampleId} (${shortList(tests)})`))}.`);
    else this.log('ok', /^L\W[^\n]*\WI\s*$/m.test(text) ? 'The LIS has no order for this sample.' : 'The analyzer received a message without orders.');
    this.emit('message', text);
  }
}
