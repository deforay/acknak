import { Exchange } from './exchange';
import * as hl7 from './hl7-orders';
import * as astm from './orders';

/** AckNak as analyzer: sends results, asks for test orders, and receives them. */
export class SimulatedInstrument extends Exchange {
  protected readonly self = 'analyzer';
  protected readonly other = 'LIS';

  protected finished(text: string): void {
    const orders = (this.protocol === 'hl7' ? hl7 : astm).orderedIn(text);
    // An L record that ends with I, or an ORC segment with DC
    const none = /^L\W[^\n]*\WI\s*$|^ORC\WDC\b/m.test(text);
    if (orders.length) this.log('ok', `The analyzer received orders: ${astm.shortList(orders.map(({ sampleId, tests }) => `${sampleId} (${astm.shortList(tests)})`))}.`);
    else this.log('ok', none ? 'The LIS has no order for this sample.' : 'The analyzer received a message without orders.');
    this.emit('message', text);
  }
}
