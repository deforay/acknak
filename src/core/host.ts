import type { Order, SendOutcome } from '../shared';
import { Exchange } from './exchange';
import * as hl7 from './hl7-orders';
import * as astm from './orders';
import { astmParts, hl7Parts } from './wire';

/** AckNak as host: receives results, and gives the tests to do for a sample, as a LIS does. */
export class SimulatedHost extends Exchange {
  orders: Order[] = [];
  protected readonly self = 'host';
  protected readonly other = 'analyzer';

  private get format() { return this.protocol === 'hl7' ? hl7 : astm; }

  /** Sends all orders, although the analyzer did not ask. */
  sendOrders(): Promise<SendOutcome> {
    return this.sendMessage(this.format.orderMessage(this.orders));
  }

  protected finished(text: string): void {
    this.log('ok', 'The host received a message.');
    this.emit('message', text);
    const requested = this.format.requestedIn(text);
    // A host that does not answer on purpose sends no orders either
    if (!requested || this.how === 'silent') return;
    const found = astm.ordersFor(this.orders, requested);
    this.log('info', `The analyzer asks for the tests of ${requested.name}. ${found.length ? 'The host sends the orders.' : 'The host has no order for it.'}`);
    void this.sendMessage(this.format.orderMessage(found, requested));
  }

  private sendMessage(message: string): Promise<SendOutcome> {
    return this.send(this.protocol === 'hl7' ? hl7Parts(message) : astmParts(message, { withChecksum: this.protocol === 'astm-checksum' }), 'normal', true);
  }
}
