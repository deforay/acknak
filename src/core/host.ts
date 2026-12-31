import type { Order, SendOutcome } from '../shared';
import { Exchange } from './exchange';
import { orderMessage, ordersFor, requestedIn } from './orders';
import { astmParts } from './wire';

/** AckNak as host: receives results, and gives the tests to do for a sample, as a LIS does. */
export class SimulatedHost extends Exchange {
  orders: Order[] = [];
  protected readonly self = 'host';
  protected readonly other = 'analyzer';

  /** Sends all orders, although the analyzer did not ask. */
  sendOrders(): Promise<SendOutcome> {
    return this.sendAstm(orderMessage(this.orders, 'new'));
  }

  protected finished(text: string): void {
    this.log('ok', 'The host received a message.');
    this.emit('message', text);
    const requested = this.protocol === 'hl7' ? null : requestedIn(text);
    if (!requested) return;
    const found = ordersFor(this.orders, requested);
    this.log('info', `The analyzer asks for the tests of ${requested.name}. ${found.length ? 'The host sends the orders.' : 'The host has no order for it.'}`);
    void this.sendAstm(orderMessage(found, 'answer'));
  }

  private sendAstm(message: string): Promise<SendOutcome> {
    if (this.protocol === 'hl7') return Promise.resolve({ ok: false, text: 'AckNak sends orders with ASTM only.' });
    return this.send(astmParts(message, { withChecksum: this.protocol === 'astm-checksum' }), 'normal', true);
  }
}
