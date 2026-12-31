import type { Order } from '../shared';
import { newId, readHl7 } from './hl7';
import { sampleIds, shortList, type Requested } from './orders';
import { stampOf } from './wire';

/** Test orders with HL7, as the Laboratory Analytical Workflow (LAW) of IHE describes them. */

const header = (type: string, profile: string, version = '2.5.1') =>
  String.raw`MSH|^~\&|ACKNAK||||${stampOf(new Date())}||${type}|${newId('SIM')}|P|${version}|||NE|AL||UNICODE UTF-8|||${profile}^IHE`;

/** The sample in the QPD segment, or null when the message asks nothing. */
export function requestedIn(text: string): Requested | null {
  const message = readHl7(text);
  const query = message?.segments.find(([type]) => type === 'QPD');
  if (!message || !query) return null;
  const all = query[1]?.split(message.component)[0] === 'WOS_ALL';
  const samples = [query[3], query[9]].map(field => (field ?? '').split(message.component)[0].split('&')[0].trim()).filter(Boolean);
  const name = all ? 'all samples' : samples.length ? shortList(samples) : 'a sample without an ID';
  return { all, samples: samples.length ? [samples] : [], name, query, version: message.segments[0][12] };
}

export function orderedIn(text: string): Order[] {
  const message = readHl7(text);
  const orders = new Map<string, string[]>();
  let sampleId = '';
  let isNew = true;
  for (const [type, ...fields] of message?.segments ?? []) {
    const first = (number: number) => (fields[number - 1] ?? '').split(message!.component)[0].split('&')[0];
    if (type === 'SPM') sampleId = first(2);
    if (type === 'SAC') sampleId = first(3) || sampleId;
    if (type === 'ORC') isNew = first(1) === 'NW';
    if (type !== 'OBR' || !isNew || !sampleId || !first(4)) continue;
    const known = orders.get(sampleId);
    if (known) known.push(first(4)); else orders.set(sampleId, [first(4)]);
  }
  return [...orders].map(([id, tests]) => ({ sampleId: id, tests }));
}

/** One message for each sample. As an answer, a message can also say that there is no order. */
export function orderMessage(orders: Order[], asked?: Requested): string {
  const start = () => header('OML^O33^OML_O33', 'LAB-28', asked?.version || undefined);
  const now = stampOf(new Date());
  if (asked && orders.length === 0) {
    const { query = [], all } = asked;
    const container = ['SAC', '', '', all ? '""' : query[3], query[9], '', '', '', '', '', query[4], query[5], '', query[6], query[7], query[8]];
    return [start(), 'SPM|1|||""|||||||U', container.join('|').replace(/\|+$/, ''), `ORC|DC||||||||${now}`].join('\n');
  }
  return orders.flatMap(({ sampleId, tests }) => [
    start(), `SPM|1|${sampleId}||ORH^Other^HL70487|||||||P`, `SAC|||${sampleId}`,
    // A code with its name and coding system goes as it is
    ...tests.flatMap(test => [`ORC|NW||||||||${now}`, `OBR||${newId('ORDER')}||${test.includes('^') ? test : `${test}^${test}^99ACK`}`])
  ]).join('\n');
}

/** The question of an analyzer: which tests must it do? HL7 asks for one sample in each message. */
export function requestMessage(first: string, count: number): string {
  return sampleIds(first, count).flatMap(sampleId => [
    header('QBP^Q11^QBP_Q11', 'LAB-27'), `QPD|WOS^Work Order Step^IHELAW|${newId('ASK')}|${sampleId}`, 'RCP|I||R^Real Time^HL70394'
  ]).join('\n');
}
