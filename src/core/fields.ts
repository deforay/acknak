import type { Explanation, FieldInfo } from '../shared';

/**
 * The names of records and fields. HL7 as in version 2.5.1, where the segment
 * name is not counted: OBX-5 is the fifth field after OBX. ASTM as in E1394,
 * where the record type is field 1: R.4 is the result value.
 */
interface RecordInfo { name: string; fields: string[] }
const record = (name: string, fields: string): RecordInfo => ({ name, fields: fields.split('|') });

const HL7: Record<string, RecordInfo> = {
  MSH: record('Message header', 'Field separator|Encoding characters|Sending application|Sending facility|Receiving application|Receiving facility|Time of message|Security|Message type|Message control ID|Processing ID|HL7 version|Sequence number|Continuation pointer|Accept acknowledgment type|Application acknowledgment type|Country code|Character set|Language of message|Alternate character set handling|Message profile'),
  MSA: record('Answer to a message', 'Acknowledgment code|Control ID of the answered message|Text message|Expected sequence number|Delayed acknowledgment type|Error condition'),
  ERR: record('Error', 'Error code and location|Error location|HL7 error code|Severity|Application error code|Application error parameter|Diagnostic information|Message for the user'),
  PID: record('Patient', 'Set ID|Patient ID|Patient identifiers|Alternate patient ID|Patient name|Mother\'s maiden name|Date of birth|Sex|Patient alias|Race|Address|County code|Home phone|Business phone|Language|Marital status|Religion|Account number'),
  PV1: record('Patient visit', 'Set ID|Patient class|Location of patient'),
  SPM: record('Sample', 'Set ID|Sample ID|Parent sample IDs|Sample type|Sample type modifier|Additives|Collection method|Source site|Source site modifier|Collection site|Sample role|Collection amount|Grouped sample count|Description|Handling code|Risk code|Collection time|Received time|Expiration time|Sample available|Reject reason|Sample quality|Sample appropriateness|Sample condition|Current quantity|Number of containers|Container type|Container condition|Child role'),
  SAC: record('Sample container', 'External accession ID|Accession ID|Container ID|Parent container ID|Equipment container ID|Sample source|Registration time|Container status|Carrier type|Carrier (rack) ID|Position in carrier|Tray type|Tray ID|Position in tray|Location|Container height|Container diameter|Barrier delta|Bottom delta|Height, diameter and delta units|Container volume|Available sample volume|Initial sample volume|Volume units'),
  OBR: record('Test order', 'Set ID|Placer order number|Filler order number|Test (universal service ID)|Priority|Requested time|Observation start time|Observation end time|Collection volume|Collector|Sample action code|Danger code|Clinical information|Sample received time|Sample source|Ordering provider|Callback phone|Placer field 1|Placer field 2|Filler field 1|Filler field 2|Results reported time|Charge|Diagnostic section|Result status|Parent result|Quantity and timing|Copies of result to'),
  ORC: record('Common order', 'Order control|Placer order number|Filler order number|Placer group number|Order status|Response flag|Quantity and timing|Parent order|Transaction time|Entered by|Verified by|Ordering provider'),
  TQ1: record('Timing and quantity', 'Set ID|Quantity|Repeat pattern|Explicit time|Relative time and units|Service duration|Start time|End time|Priority'),
  OBX: record('Test result', 'Set ID|Value type|Test (observation ID)|Observation sub-ID|Result value|Units|Reference range|Abnormal flags|Probability|Nature of abnormal test|Result status|Effective date of reference range|Access checks|Time of observation|Producer ID|Operator (responsible observer)|Method|Instrument ID|Time of analysis|Observation site|Observation instance ID|Mood code|Performing organization|Address of organization|Medical director|Release category|Root cause|Local process control|Observation type'),
  TCD: record('Test code details', 'Test (universal service ID)|Auto-dilution factor|Rerun dilution factor|Pre-dilution factor|Endogenous content of diluent|Automatic repeat allowed|Reflex allowed|Analyte repeat status'),
  INV: record('Reagent or control', 'Substance ID|Substance status|Substance type|Container ID|Container carrier ID|Position on carrier|Initial quantity|Current quantity|Available quantity|Consumption quantity|Quantity units|Expiration time|First used time|On-board stability|Test or fluid ID|Lot number|Manufacturer ID|Supplier ID'),
  NTE: record('Note', 'Set ID|Source of comment|Comment|Comment type'),
  QPD: record('Query', 'Query name|Query tag|Query parameters, often the sample ID'),
  RCP: record('Response control', 'Query priority|Quantity limit|Response mode')
};

const ASTM: Record<string, RecordInfo> = {
  H: record('Message header', 'Record type|Delimiters|Message control ID|Access password|Sender name or ID|Sender address|Reserved|Sender phone|Sender characteristics|Receiver ID|Comment|Processing ID|Version|Time of message'),
  P: record('Patient', 'Record type|Sequence number|Patient ID of the practice|Patient ID of the laboratory|Patient ID 3|Patient name|Mother\'s maiden name|Date of birth|Sex|Race|Address|Reserved|Phone|Attending physician'),
  O: record('Test order', 'Record type|Sequence number|Sample ID|Sample ID of the instrument|Test (universal test ID)|Priority|Requested time|Collection time|Collection end time|Collection volume|Collector ID|Action code|Danger code|Clinical information|Sample received time|Sample type|Ordering physician|Physician phone|User field 1|User field 2|Laboratory field 1|Laboratory field 2|Results reported time|Instrument charge|Instrument section ID|Report type'),
  R: record('Test result', 'Record type|Sequence number|Test (universal test ID)|Result value|Units|Reference range|Abnormal flags|Nature of abnormality testing|Result status|Date of change in normal values|Operator|Test start time|Test end time|Instrument ID'),
  C: record('Comment', 'Record type|Sequence number|Comment source|Comment text|Comment type'),
  Q: record('Request for information', 'Record type|Sequence number|First sample ID|Last sample ID|Test (universal test ID)|Nature of time limits|Begin time|End time|Physician|Physician phone|User field 1|User field 2|Status code'),
  M: record('Manufacturer information', 'Record type|Sequence number'),
  S: record('Scientific information', 'Record type|Sequence number'),
  L: record('End of message', 'Record type|Sequence number|Termination code')
};

const CODED = ['Code', 'Text', 'Coding system', 'Alternate code', 'Alternate text', 'Alternate coding system'];
const UNIVERSAL_TEST = ['Reserved', 'Reserved', 'Reserved', 'Test code of the manufacturer'];
const COMPONENTS: Record<string, string[]> = {
  'MSH-9': ['Message code', 'Trigger event', 'Message structure'], 'OBX-3': CODED, 'OBX-6': CODED, 'OBX-8': CODED, 'OBR-4': CODED,
  'SPM-4': CODED, 'SPM-11': CODED, 'INV-1': CODED, 'INV-2': CODED, 'INV-3': CODED, 'TCD-1': CODED,
  'PID-5': ['Family name', 'Given name'], 'P.6': ['Family name', 'Given name'],
  'O.5': UNIVERSAL_TEST, 'R.3': UNIVERSAL_TEST
};

const MEANINGS: Record<string, Record<string, string>> = {
  'OBX-11': { F: 'final', P: 'preliminary', C: 'corrected', X: 'no result could be obtained', I: 'not ready yet', R: 'not verified' },
  'OBX-2': { ST: 'text', NM: 'number', CE: 'code', CWE: 'code', DR: 'time range', NA: 'list of numbers', EI: 'identifier', TX: 'text', SN: 'number with sign' },
  'MSA-1': { AA: 'accepted', AE: 'error', AR: 'refused', CA: 'accepted', CE: 'error', CR: 'refused' },
  'MSH-11': { P: 'production', T: 'training', D: 'debugging' },
  'SPM-11': { P: 'patient sample', Q: 'control sample', C: 'calibrator' },
  'H.12': { P: 'production', T: 'training', D: 'debugging', Q: 'quality control' },
  'O.26': { F: 'final results', P: 'preliminary results', C: 'correction of results sent before', X: 'the test could not be done', O: 'order', Q: 'answer to a query' },
  'R.7': { L: 'below normal', H: 'above normal', LL: 'below panic normal', HH: 'above panic normal', '<': 'below the range', '>': 'above the range', N: 'normal', A: 'abnormal' },
  'R.9': { F: 'final', P: 'preliminary', C: 'corrected', X: 'the test could not be done', V: 'verified by an operator', R: 'sent before', I: 'not ready yet', S: 'partial' },
  'L.3': { N: 'normal end', T: 'stopped by the sender', E: 'error', Q: 'error in the last request', F: 'last request is done' }
};

/**
 * The message without frames, with the place in the text of each character.
 * A record that is cut into two frames is one record again.
 */
function withPlaces(text: string): { character: string; place: number }[] {
  const named = /<(CR|LF)>/.test(text);
  const overhead = /<STX>[0-7]?|<(?:ETX|ETB)>[0-9A-Fa-f]{0,2}(?:<CR>)?(?:<LF>)?[\r\n]*|<[A-Z]{2,3}>/y;
  const kept: { character: string; place: number }[] = [];
  for (let place = 0; place < text.length;) {
    overhead.lastIndex = place;
    const found = /<(?:NUL|STX|ETX|EOT|ENQ|ACK|LF|VT|CR|NAK|ETB|FS)>/.test(text.slice(place, place + 5)) && text[place] === '<' ? overhead.exec(text)?.[0] : undefined;
    if (found) {
      if (found === '<CR>') kept.push({ character: '\n', place });
      place += found.length;
      continue;
    }
    if (!/[\r\n]/.test(text[place])) kept.push({ character: text[place], place });
    else if (!named) kept.push({ character: '\n', place });
    place++;
  }
  return kept;
}

const TIME = /^(\d{4})(\d\d)(\d\d)(?:(\d\d)(\d\d)(\d\d)?)?(?:[+-]\d{4})?$/;
function meaningOf(field: string, value: string): string {
  const known = MEANINGS[field]?.[value];
  if (known) return known;
  const time = TIME.exec(value);
  if (!time || +time[2] > 12 || +time[3] > 31 || !/^(19|20)/.test(value)) return '';
  return `${time[1]}-${time[2]}-${time[3]}${time[4] ? ` ${time[4]}:${time[5]}${time[6] ? `:${time[6]}` : ''}` : ''}`;
}

/** Names the record and the field at a place in the text. */
export function explain(text: string, place: number): Explanation | null {
  const kept = withPlaces(text);
  let at = kept.findIndex(item => item.place >= place);
  if (at === -1) at = kept.length;
  let first = at;
  while (first > 0 && kept[first - 1].character !== '\n') first--;
  let end = at;
  while (end < kept.length && kept[end].character !== '\n') end++;
  // Spaces before a record do not count, as when it is sent
  while (first < end && kept[first].character === ' ') first++;
  const line = kept.slice(first, end).map(({ character }) => character).join('');
  const type = /^(?:[A-Z][A-Z0-9]{2}|[A-Z])(?=\W|$)/.exec(line)?.[0];
  if (!type) return null;

  const isHl7 = type.length === 3;
  const info = (isHl7 ? HL7 : ASTM)[type];
  const separator = line[type.length] ?? '|';
  const message = kept.map(({ character }) => character).join('');
  // Each message names its own separators in the header
  const header = message.slice(0, kept.indexOf(kept[first]) + line.length).split('\n').findLast(other => isHl7 ? other.startsWith('MSH') : /^H\W/.test(other));
  const [component, repeat] = isHl7 ? [header?.[4] ?? '^', header?.[5] ?? '~'] : [header?.[3] ?? '^', header?.[2] ?? '\\'];

  const values = line.split(separator);
  // MSH-1 is the separator itself
  const shift = type === 'MSH' ? 1 : 0;
  const nameOf = (index: number) => {
    const number = isHl7 ? index + shift : index + 1;
    return { id: isHl7 ? `${type}-${number}` : `${type}.${number}`, name: info?.fields[number - 1] ?? 'Not a standard field' };
  };
  let start = first;
  const fields: FieldInfo[] = [];
  let current = 0;
  values.forEach((value, index) => {
    if (at >= start) current = index;
    // An empty field at the end of the line has no character of its own
    const where = kept[start]?.place ?? text.length;
    const { id, name } = nameOf(index);
    fields.push({ id: isHl7 && index === 0 ? type : id, name: isHl7 && index === 0 ? 'Segment name' : name, value, meaning: meaningOf(id, value), place: where, end: value ? kept[start + value.length - 1].place + 1 : where });
    start += value.length + 1;
  });

  const field = fields[current];
  let part = '';
  const isDelimiters = (type === 'MSH' || type === 'H') && current === 1;
  if (!isDelimiters && current > 0 && (field.value.includes(component) || field.value.includes(repeat))) {
    const fieldStart = first + values.slice(0, current).join(separator).length + 1;
    const before = field.value.slice(0, Math.max(0, at - fieldStart));
    const repetition = before.split(repeat);
    const number = repetition.at(-1)!.split(component).length;
    const value = field.value.split(repeat)[repetition.length - 1].split(component)[number - 1];
    const name = COMPONENTS[field.id]?.[number - 1];
    part = `Part ${number}${name ? ` (${name})` : ''}${repetition.length > 1 ? ` of repetition ${repetition.length}` : ''}: ${value || 'empty'}`;
    if (!field.meaning) field.meaning = MEANINGS[field.id]?.[value] ?? '';
  }
  return { record: type, recordName: info?.name ?? 'Not a known record', field: current, part, fields };
}
