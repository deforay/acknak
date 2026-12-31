/**
 * Turns readable messages into the bytes that an instrument sends, and back.
 * ASTM follows E1381 (ENQ, numbered frames, EOT). HL7 uses MLLP blocks.
 */
import type { Protocol } from '../shared';

/** One write to the network, and the answer that the instrument waits for after it. */
export interface Part {
  bytes: Buffer;
  answer: 'astm' | 'hl7' | 'none';
  /** The message control ID (MSH-10) that an HL7 answer must name */
  id?: string;
}

const NAMES: Record<number, string> = {
  0: 'NUL', 2: 'STX', 3: 'ETX', 4: 'EOT', 5: 'ENQ', 6: 'ACK', 10: 'LF', 11: 'VT', 13: 'CR', 21: 'NAK', 23: 'ETB', 28: 'FS'
};
const CODES = new Map(Object.entries(NAMES).map(([code, name]) => [name, String.fromCharCode(Number(code))]));
const TOKEN = new RegExp(`<(${[...CODES.keys()].join('|')})>`, 'g');
// Every control character except tab, line feed and carriage return
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f]/;

const ENQ = Buffer.from([5]);
const EOT = Buffer.from([4]);
const CR = '\r';

/** The lines of a message, without empty ones. */
export function linesOf(text: string): string[] {
  return text.split(/\r\n|\r|\n/).map(line => line.trimStart()).filter(line => line.trim() !== '');
}

/** A time as both protocols write it: 20260131235959. */
export function stampOf(time: Date): string {
  return [time.getFullYear(), time.getMonth() + 1, time.getDate(), time.getHours(), time.getMinutes(), time.getSeconds()].map(part => String(part).padStart(2, '0')).join('');
}

/** The sum of all bytes after STX up to and including ETX or ETB, as two hex digits. */
export function checksum(bytes: Buffer): string {
  return (bytes.reduce((sum, byte) => sum + byte, 0) & 0xff).toString(16).toUpperCase().padStart(2, '0');
}

function frame(number: number, body: Buffer, withChecksum: boolean, last = true): Buffer {
  const counted = Buffer.concat([Buffer.from(String(number % 8)), body, Buffer.from([last ? 3 : 23])]);
  return Buffer.concat([Buffer.from([2]), counted, Buffer.from((withChecksum ? checksum(counted) : '') + '\r\n')]);
}

/** Groups lines into messages. A new message starts at each header line. */
function messagesIn(text: string, isHeader: (line: string) => boolean): string[][] {
  const messages: string[][] = [];
  for (const line of linesOf(text)) {
    if (messages.length === 0 || isHeader(line)) messages.push([]);
    messages.at(-1)!.push(line);
  }
  return messages;
}

/** The longest text of a frame. The first edition of the standard allows 240, and later editions allow more. */
const FRAME_SIZE = 240;

export interface AstmStyle {
  withChecksum: boolean;
  /**
   * Fills each frame with as much of the message as fits, and sends each
   * message in its own session, as the GeneXpert does. Without it, each record
   * starts a new frame, and one session holds all messages.
   */
  fillsFrames?: boolean;
  frameSize?: number;
}

/** Cuts a text into the bodies of frames. Only the last one ends the text. */
function cut(text: string, size: number): { body: Buffer; last: boolean }[] {
  const bytes = Buffer.from(text);
  const bodies: { body: Buffer; last: boolean }[] = [];
  for (let start = 0; start < bytes.length; start += size) bodies.push({ body: bytes.subarray(start, start + size), last: start + size >= bytes.length });
  return bodies;
}

export function astmParts(text: string, { withChecksum, fillsFrames, frameSize = FRAME_SIZE }: AstmStyle): Part[] {
  const messages = messagesIn(text, line => /^H\|/.test(line)).map(records => records.map(record => record + CR));
  const sessions = fillsFrames ? messages.map(records => cut(records.join(''), frameSize)) : messages.length ? [messages.flat().flatMap(record => cut(record, frameSize))] : [];
  return sessions.flatMap(frames => [
    { bytes: ENQ, answer: 'astm' as const },
    ...frames.map(({ body, last }, index) => ({ bytes: frame(index + 1, body, withChecksum, last), answer: 'astm' as const })),
    { bytes: EOT, answer: 'none' as const }
  ]);
}

/** MSH-10. The character after MSH separates the fields. */
function controlId(message: string): string | undefined {
  const header = /MSH[^\r\n]*/.exec(message)?.[0];
  return header?.split(header[3])[9] || undefined;
}

export function hl7Parts(text: string): Part[] {
  return messagesIn(text, line => line.startsWith('MSH')).map(segments => {
    const message = segments.join(CR) + CR;
    return { bytes: Buffer.from(`\x0b${message}\x1c\r`), answer: 'hl7' as const, id: controlId(message) };
  });
}

/** True when the text has control characters, or their names such as <STX>. */
export function isFramed(text: string): boolean {
  return CONTROL.test(text) || text.search(TOKEN) !== -1;
}

/**
 * The bytes of a text that is sent exactly as it is. <STX> and other names
 * stand for control characters. When the text has names for the line ends,
 * its own line ends are there for reading only.
 */
export function exactBytes(text: string): Buffer {
  const named = /<(CR|LF)>/.test(text);
  const lines = named ? text.replace(/[\r\n]+/g, '') : text.replace(/\r\n|\n/g, CR);
  return Buffer.from(lines.replace(TOKEN, (_all, name: string) => CODES.get(name)!));
}

/** Cuts exact bytes at the places where an instrument waits for an answer. */
export function exactParts(text: string, protocol: Protocol): Part[] {
  const bytes = exactBytes(text).toString('latin1');
  const pieces = protocol === 'hl7'
    ? bytes.match(/\x0b[^\x1c]*\x1c\r?|\x0b?[^\x0b]+/g)
    : bytes.match(/\x05|\x04|\x02[^\x03\x17]*[\x03\x17](?:[0-9A-Fa-f]{2})?\r?\n?|\x02[^]*$|[^\x02\x04\x05]+/g);
  return (pieces ?? []).map(piece => {
    const part = Buffer.from(piece, 'latin1');
    if (protocol === 'hl7') {
      return piece.includes('\x1c') ? { bytes: part, answer: 'hl7', id: controlId(piece) } : { bytes: part, answer: 'none' };
    }
    return { bytes: part, answer: piece === '\x05' || /^\x02[^]*[\x03\x17]/.test(piece) ? 'astm' : 'none' };
  });
}

/** Bytes as readable text: control characters by name, one record on each line. */
export function visible(bytes: Buffer): string {
  let text = bytes.toString('utf8');
  if (text.includes('\uFFFD')) text = bytes.toString('latin1');
  return text
    .replace(/[\x00-\x1f]/g, character => {
      const name = NAMES[character.charCodeAt(0)];
      return name ? `<${name}>` : character === '\t' ? '\t' : `<${character.charCodeAt(0).toString(16).padStart(2, '0')}>`;
    })
    .replace(/(<CR><LF>|<CR>(?!<LF>)|<ENQ>|<EOT>)(?=[^])(?!<(?:ETX|FS|ETB)>)/g, '$1\n');
}

/** The readable message inside framed text: no frame numbers, checksums or control characters. */
export function withoutFrames(text: string): string {
  const bytes = exactBytes(text).toString('utf8');
  const bodies = [...bytes.matchAll(/\x02[0-7]([^\x03\x17]*)[\x03\x17]/g)].map(match => match[1]);
  const message = bodies.length ? bodies.join('') : bytes;
  return linesOf(message.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '\r')).join('\n');
}
