import { explain } from './fields';

const CONTROLS: Record<string, string> = { '\x05': 'ENQ Can I send?', '\x06': 'ACK Accepted', '\x15': 'NAK Refused', '\x04': 'EOT Finished' };
const ANSWERS: Record<string, string> = { AA: 'accepted', CA: 'accepted', AE: 'error', CE: 'error', AR: 'refused', CR: 'refused' };
const MESSAGES: Record<string, string> = { OUL: 'Results', ORU: 'Results', QBP: 'Question for orders', OML: 'Test orders' };

function frameStep(number: string, body: string): string {
  const found = /^[A-Z]\W/.test(body) ? explain(body, 0) : null;
  if (!found) return `${number} Next part of the message`;
  const value = found.record === 'R' ? found.fields[3]?.value : found.record === 'O' || found.record === 'Q' ? found.fields[2]?.value : '';
  return `${number} ${found.recordName}${value ? ` ${value}` : ''}`;
}

function hl7Step(message: string): string {
  const segment = (name: string) => message.split(/[\r\n]+/).find(line => line.startsWith(name));
  const answer = segment('MSA');
  if (answer) {
    const code = answer.split(answer[3])[1];
    return `${code} Answer: ${ANSWERS[code] ?? 'unknown'}`;
  }
  const header = segment('MSH');
  if (!header) return '';
  const fields = header.split(header[3]);
  return `${MESSAGES[(fields[8] ?? '').slice(0, 3)] ?? 'Message'}${fields[9] ? `, ID ${fields[9]}` : ''}`;
}

/** Says in plain words what these bytes are. Empty when they are only a piece of something. */
export function stepOf(bytes: Buffer): string {
  const text = bytes.toString('utf8');
  const steps: string[] = [];
  const parts = /[\x04\x05\x06\x15]|\x02([0-7])([^\x02\x03\x17]*)[\x03\x17]|\x0b([^\x0b\x1c]*)\x1c/g;
  for (const [all, number, body, message] of text.matchAll(parts)) {
    steps.push(CONTROLS[all] ?? (message === undefined ? frameStep(number, body) : hl7Step(message)));
  }
  const known = steps.filter(Boolean);
  return known.length > 3 ? `${known.slice(0, 3).join(', ')} and ${known.length - 3} more` : known.join(', ');
}
