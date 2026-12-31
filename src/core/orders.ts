import type { Order } from '../shared';
import { sampleIdAfter } from './samples';
import { linesOf, stampOf } from './wire';

/** What an analyzer asks for: the samples, or all orders that the host has. */
export interface Requested {
  all: boolean;
  samples: string[][];
  name: string;
  /** Of HL7: the QPD segment and the version of the question, because the answer repeats them */
  query?: string[];
  version?: string;
}

/** The IDs of samples that follow each other. */
export function sampleIds(first: string, count: number): string[] {
  return Array.from({ length: Math.max(1, Math.min(200, Math.trunc(count) || 1)) }, (_, index) => sampleIdAfter(first, index));
}

/** A list for the conversation. A very long one shows only its start. */
export function shortList(items: string[]): string {
  const shown = items.slice(0, 10).map(item => item.length > 100 ? `${item.slice(0, 100)}...` : item).join(', ');
  return items.length > 10 ? `${shown} and ${items.length - 10} more` : shown;
}

/** The records of an ASTM message. Each header names its own separators: field, repeat, component. */
function recordsOf(text: string): { type: string; fields: string[]; repeat: string; component: string }[] {
  let [separator, repeat, component] = '|\\^';
  return linesOf(text).map(line => {
    if (/^H\W/.test(line)) [separator, repeat, component] = [line[1], line[2] ?? '\\', line[3] ?? '^'];
    const fields = line.split(separator);
    return { type: fields[0], fields, repeat, component };
  });
}

/** The samples in the Q records, or null when the message asks nothing. */
export function requestedIn(text: string): Requested | null {
  const queries = recordsOf(text).filter(({ type }) => type === 'Q');
  if (queries.length === 0) return null;
  // Instruments put the sample ID in different parts of the field, so every part stays
  const samples = queries.flatMap(({ fields, repeat, component }) => (fields[2] ?? '').split(repeat)
    .map(sample => sample.split(component).map(part => part.trim()).filter(Boolean))).filter(parts => parts.length);
  const all = samples.length === 0 || samples.some(parts => parts.some(part => part.toUpperCase() === 'ALL'));
  return { all, samples, name: all ? 'all samples' : shortList(samples.map(parts => parts.join(' '))) };
}

export function ordersFor(orders: Order[], { all, samples }: Requested): Order[] {
  const asked = new Set(samples.flat());
  return all ? orders : orders.filter(({ sampleId }) => asked.has(sampleId));
}

export function orderedIn(text: string): Order[] {
  const orders = new Map<string, string[]>();
  for (const { type, fields, repeat, component } of recordsOf(text)) {
    const sampleId = (fields[2] ?? '').split(component).find(Boolean);
    if (type !== 'O' || !sampleId) continue;
    const tests = (fields[4] ?? '').split(repeat).map(test => test.split(component).find(Boolean) ?? '').filter(Boolean);
    const known = orders.get(sampleId);
    if (known) for (const test of tests) known.push(test);
    else orders.set(sampleId, tests);
  }
  return [...orders].map(([sampleId, tests]) => ({ sampleId, tests }));
}

const header = () => String.raw`H|\^&|||ACKNAK|||||||P|1|${stampOf(new Date())}`;

/** One O record for each test. As an answer, the message also says when there is no order. */
export function orderMessage(orders: Order[], asked?: Requested): string {
  const [action, report, end] = asked ? ['A', 'Q', orders.length ? 'F' : 'I'] : ['N', 'O', 'N'];
  return [
    header(),
    ...orders.flatMap(({ sampleId, tests }, index) => [
      `P|${index + 1}`,
      ...tests.map((test, order) => `O|${order + 1}|${sampleId}||^^^${test}|R||||||${action}||||||||||||||${report}`)
    ]),
    `L|1|${end}`
  ].join('\n');
}

/** The question of an analyzer: which tests must it do for these samples? */
export function requestMessage(first: string, count: number): string {
  const samples = sampleIds(first, count).map(sampleId => `^${sampleId}`);
  return [header(), `Q|1|${samples.join('\\')}||^^^ALL||||||||O`, 'L|1|N'].join('\n');
}
