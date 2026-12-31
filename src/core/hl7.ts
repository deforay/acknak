import { linesOf, stampOf } from './wire';

/** An HL7 message in its parts. Each segment is a list, and the number of a field is its place: OBX-5 is segment[5]. */
export interface Hl7Message { separator: string; component: string; segments: string[][] }

let lastId = 0;
/** An ID that no message or order had before. */
export const newId = (start: string) => `${start}${Date.now()}-${++lastId}`;

/** Null when the text does not start with a message header. */
export function readHl7(text: string): Hl7Message | null {
  const lines = linesOf(text);
  const separator = lines[0]?.startsWith('MSH') ? lines[0][3] : '';
  if (!separator) return null;
  return {
    separator,
    component: lines[0][4] ?? '^',
    // MSH-1 is the separator itself
    segments: lines.map(line => line.split(separator)).map(fields => fields[0] === 'MSH' ? ['MSH', separator, ...fields.slice(1)] : fields)
  };
}

/** An answer has an MSA segment. A wrong one can also have only the type ACK. */
export function isAnswer(text: string): boolean {
  return /^MSA/m.test(text) || readHl7(text)?.segments[0][9]?.split(/\W/)[0] === 'ACK';
}

/** The type and the profile of the answers that IHE LAW describes. Every other message gets a plain ACK. */
const LAW: Record<string, { type: string[]; profile: string; more: (message: Hl7Message, refused: boolean) => string[][] }> = {
  'QBP Q11': { type: ['RSP', 'K11', 'RSP_K11'], profile: 'LAB-27', more: questionBack },
  'OML O33': { type: ['ORL', 'O34', 'ORL_O42'], profile: 'LAB-28', more: (message, refused) => refused ? [] : ordersBack(message) }
};

/** `refusal` is the reason when the message is not accepted. */
export function answerTo(message: Hl7Message | null, refusal = ''): string {
  const { separator, component, segments: [header] } = message ?? { separator: '|', component: '^', segments: [[]] };
  const [code, event, structure] = (header[9] ?? '').split(component);
  const law = message ? LAW[`${code} ${event}`] : undefined;
  const type = law?.type ?? ['ACK', ...(event ? [event] : []), ...(event && structure ? ['ACK'] : [])];
  return [
    ['MSH', header[2] ?? '^~\\&', 'ACKNAK', '', header[3] ?? '', header[4] ?? '', stampOf(new Date()), '', type.join(component), newId('ACK'), header[11] || 'P', header[12] || '2.5.1',
      ...(law ? ['', '', '', '', '', 'UNICODE UTF-8', '', '', [law.profile, 'IHE'].join(component)] : [])],
    ['MSA', refusal ? 'AR' : 'AA', header[10] ?? '', ...(refusal ? [refusal] : [])],
    ...(law && refusal ? [['ERR', '', '', ['207', 'Application internal error', 'HL70357'].join(component), 'E']] : []),
    ...(message && law?.more(message, !!refusal) || [])
  ].map(fields => fields.join(separator)).join('\r');
}

/** The answer to a question repeats it. The orders come after it, in their own message. */
function questionBack({ segments }: Hl7Message, refused: boolean): string[][] {
  const question = segments.find(([type]) => type === 'QPD');
  return question ? [['QAK', question[2] ?? '', refused ? 'AR' : 'OK', question[1] ?? ''], question] : [];
}

/** The answer to orders says for each one that it is accepted (OK), or cancelled as asked (CR). */
function ordersBack({ segments }: Hl7Message): string[][] {
  const back: string[][] = [];
  let order: string[] | null = null;
  for (const segment of segments) {
    if (segment[0] === 'SPM' || segment[0] === 'SAC') back.push(segment);
    if (segment[0] === 'ORC') {
      order = segment[1] === 'NW' ? ['ORC', 'OK', segment[2] ?? '', '', '', 'SC'] : segment[1] === 'CA' ? ['ORC', 'CR', segment[2] ?? '', '', '', 'CA'] : null;
      if (order) back.push(order);
    }
    // The ID of an order is in OBR-2
    if (segment[0] === 'OBR' && order) order[2] ||= segment[2] ?? '';
  }
  // "No order" needs no list
  return back.some(([type]) => type === 'ORC') ? back : [];
}
