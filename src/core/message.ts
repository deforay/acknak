import type { Protocol } from '../shared';
import { isFramed, linesOf, withoutFrames } from './wire';

const segmentsOf = (text: string) => linesOf(isFramed(text) ? withoutFrames(text) : text);

/** What looks wrong in a message. A person can send it anyway, because a wrong message is a useful test. */
export function problemsIn(text: string, protocol: Protocol): string[] {
  const lines = segmentsOf(text);
  if (lines.length === 0) return ['The message is empty.'];
  const isHl7 = lines.some(line => line.startsWith('MSH'));
  const problems: string[] = [];
  if (protocol === 'hl7') {
    if (!isHl7) return [lines.some(line => /^H\|/.test(line)) ? 'This looks like an ASTM message, but the instrument uses HL7.' : 'An HL7 message starts with MSH.'];
    const separator = lines.find(line => line.startsWith('MSH'))![3];
    const field = (line: string, index: number) => line.split(separator)[index] ?? '';
    if (!lines[0].startsWith('MSH')) problems.push('An HL7 message starts with MSH.');
    if (lines.some(line => line.startsWith('MSH') && !field(line, 9))) problems.push('The message has no control ID (MSH-10).');
    if (lines.some(line => line.startsWith('MSH') && /^OUL|^ORU/.test(field(line, 8)))) {
      // An ORU message has the sample ID in the order
      const ids = lines.filter(line => /^(SPM|SAC|OBR)/.test(line)).map(line => line.startsWith('SAC') ? field(line, 3) : field(line, 2) || field(line, 3));
      if (!ids.some(id => id.split('&')[0])) problems.push('No sample ID found (SPM-2, SAC-3 or OBR-3).');
      if (!lines.some(line => line.startsWith('OBX'))) problems.push('The message has no result (OBX).');
    }
    const strange = lines.find(line => !/^[A-Z][A-Z0-9]{2}(\W|$)/.test(line));
    if (strange) problems.push(`This line does not look like an HL7 segment: ${strange.slice(0, 40)}`);
    return problems;
  }
  if (isHl7) return ['This looks like an HL7 message, but the instrument uses ASTM.'];
  if (!/^H\|/.test(lines[0])) problems.push('An ASTM message starts with an H record.');
  if (!/^L\|/.test(lines.at(-1)!)) problems.push('An ASTM message ends with an L record.');
  const orders = lines.filter(line => line.startsWith('O|'));
  if (orders.length && orders.some(line => !line.split('|')[2]?.replace(/\^/g, ''))) problems.push('An O record has no sample ID.');
  // A question for orders, and the orders themselves, have no results
  const isOrder = lines.some(line => line.startsWith('Q|')) || orders.some(line => /^[OQ]$/.test(line.split('|')[25] ?? ''));
  if (!isOrder && !lines.some(line => line.startsWith('R|'))) problems.push('The message has no result (R record).');
  const strange = lines.find(line => !/^[A-Z]\|/.test(line));
  if (strange) problems.push(`This line does not look like an ASTM record: ${strange.slice(0, 40)}`);
  return problems;
}

/**
 * Replaces sample IDs, and removes the names and other data of patients and
 * operators. Comments can still hold a name, so a person must read the text.
 */
export function withoutPersonalData(text: string): string {
  const lines = segmentsOf(text);
  const replacements = new Map<string, string>();
  const madeUp = (value: string) => {
    const id = value.split(/[&^]/)[0].trim();
    if (id === '' || id === '""') return;
    if (!replacements.has(id)) replacements.set(id, `SIM-${String(replacements.size + 1).padStart(4, '0')}`);
  };
  const cleaned = lines.map(line => {
    const separator = line[/^MSH/.test(line) ? 3 : line.search(/[^A-Z0-9]/)] ?? '|';
    const fields = line.split(separator);
    const clear = (...indexes: number[]) => indexes.forEach(index => { if (fields[index]) fields[index] = ''; });
    const from = (first: number) => { for (let index = first; index < fields.length; index++) clear(index); };
    switch (fields[0]) {
      case 'SPM': madeUp(fields[2] ?? ''); madeUp(fields[3] ?? ''); break;
      case 'SAC': madeUp(fields[3] ?? ''); break;
      case 'O': madeUp(fields[2] ?? ''); madeUp(fields[3] ?? ''); clear(10, 16); break;
      case 'Q': [fields[2], fields[3]].forEach(field => field?.split(/[\\@^]/).filter(part => part.toUpperCase() !== 'ALL').forEach(madeUp)); clear(8, 9); break;
      case 'QPD': madeUp(fields[3] ?? ''); madeUp(fields[9] ?? ''); break;
      case 'P': case 'PID': from(2); break;
      case 'NK1': case 'PD1': case 'PV1': case 'PV2': case 'GT1': case 'IN1': from(1); break;
      case 'OBR': madeUp(fields[2] ?? ''); madeUp(fields[3] ?? ''); clear(10, 16, 28, 32, 33, 34, 35); break;
      case 'ORC': clear(10, 11, 12, 19); break;
      case 'OBX': clear(16, 23, 24, 25); break;
      case 'R': clear(10); break;
      case 'MSH': clear(3, 5); break;
      case 'H': fields[4] = (fields[4] ?? '').split('^').length > 1 ? fields[4] : ''; clear(5, 6, 8, 9); break;
    }
    return fields.join(separator);
  }).join('\n');
  // The longest first, so that an ID inside another one does not break it
  const ids = [...replacements.keys()].sort((one, other) => other.length - one.length);
  if (ids.length === 0) return cleaned;
  const anyId = new RegExp(`(?<![A-Za-z0-9])(?:${ids.map(id => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![A-Za-z0-9])`, 'g');
  return cleaned.split('\n').map(line => line.split('|').map((field, index) => {
    // Short numbers are also positions and counts. Change those only where the ID stands.
    const holdsId = (/^(SPM|SAC|OBR|QPD|O|Q)\|/.test(line) && (index === 2 || index === 3)) || (line.startsWith('QPD|') && index === 9);
    return field.replace(anyId, id => holdsId || (index > 1 && id.length > 4) ? replacements.get(id)! : id);
  }).join('|')).join('\n');
}
