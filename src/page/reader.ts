import type { Explanation } from '../shared';
import { byId, element, fieldRow, problemLine } from './dom.js';
import { MessageScreen } from './screen.js';

/** The screen that explains a whole message. It needs no connection, and it saves nothing. */
const EXAMPLE = [
  'MSH|^~\\&|ANALYZER|LAB|LIS|LAB|20260102101500||OUL^R22^OUL_R22|MSG0001|P|2.5.1',
  'SPM|1|SIM-0001||PLAS^Plasma^HL70487',
  'OBR|1|SIM-0001||HIVVL^HIV viral load^L',
  'OBX|1|NM|HIVVL^HIV viral load^L||1250|cp/mL|||||F|||20260102101200||TECH01'
].join('\n');

const area = byId<HTMLTextAreaElement>('read-text');
const screen = new MessageScreen(area, byId<HTMLPreElement>('read-ink'), 'read');
const list = byId('read-records');
let records: Explanation[] = [];
/** The rows of each record, by the number of the field. */
let rows: Map<number, HTMLElement>[] = [];
let showsEmpty = false;
let reading = 0;
let timer: number | undefined;

async function read(notice = ''): Promise<void> {
  const mine = ++reading;
  const text = area.value;
  screen.show();
  const [found, { problems }] = text.trim()
    ? await Promise.all([simulator.explainAll(text), simulator.check(text, /(^|[\n>])\s*MSH/.test(text) ? 'hl7' : 'astm-checksum')])
    : [[], { problems: [] }];
  if (mine !== reading) return;
  records = found;
  byId('read-problems').replaceChildren(...(notice ? [problemLine(notice, true)] : []), ...problems.map(problem => problemLine(problem)));
  byId('read-nothing').hidden = records.length > 0;
  byId('read-empty').hidden = list.hidden = records.length === 0;
  showRecords();
}

function showRecords(): void {
  rows = [];
  list.replaceChildren(...records.map(record => {
    const block = element('li');
    const title = element('h3');
    title.append(element('b', '', record.record), record.recordName);
    const table = element('ul');
    const byField = new Map<number, HTMLElement>();
    record.fields.forEach((field, index) => {
      if (index === 0 || !(field.value || showsEmpty)) return;
      const line = element('li', field.value ? '' : 'none');
      const row = fieldRow(field, field.value || 'empty');
      if (field.meaning) row.append(element('span', 'meaning', field.meaning));
      row.addEventListener('click', () => { screen.goTo(field.place); showCurrent(); });
      line.append(row);
      const parts = field.parts.filter(part => part.value);
      if (parts.length > 1) {
        const inner = element('dl');
        parts.forEach(part => inner.append(element('dt', '', part.label), element('dd', '', part.meaning ? `${part.value} (${part.meaning})` : part.value)));
        line.append(inner);
      }
      byField.set(index, line);
      table.append(line);
    });
    rows.push(byField);
    block.append(title, table);
    return block;
  }));
  showCurrent(false);
}

/** Marks the field at the cursor on both sides. */
function showCurrent(scroll = true): void {
  list.querySelector('[aria-current]')?.removeAttribute('aria-current');
  const place = area.selectionStart;
  const index = records.findIndex(record => record.end >= place);
  const record = records[index];
  if (record) record.field = Math.max(0, record.fields.findLastIndex(field => field.place <= place));
  screen.mark(record);
  const row = record && rows[index].get(record.field);
  row?.setAttribute('aria-current', 'true');
  if (scroll) row?.scrollIntoView({ block: 'nearest' });
}

function showText(text: string, notice = ''): void {
  area.value = text;
  screen.goTo(0);
  area.scrollTop = area.scrollLeft = 0;
  list.scrollTop = 0;
  void read(notice);
}

/** Opens the screen, with this text if there is one. */
export function openReader(text?: string): void {
  if (text !== undefined) showText(text);
  else area.focus();
}

area.addEventListener('input', () => {
  screen.show();
  clearTimeout(timer);
  timer = setTimeout(() => void read(), 150);
});
screen.onPasteWithCodes(() => void read());
document.addEventListener('selectionchange', () => { if (document.activeElement === area) showCurrent(); });
byId('read-open').addEventListener('click', async () => {
  const file = await simulator.openFile();
  if (file) showText('text' in file ? file.text : area.value, 'problem' in file ? file.problem : '');
});
byId('read-example').addEventListener('click', () => showText(EXAMPLE));
byId('read-clear').addEventListener('click', () => showText(''));
byId('read-empty').addEventListener('click', () => {
  showsEmpty = !showsEmpty;
  byId('read-empty').setAttribute('aria-pressed', String(showsEmpty));
  byId('read-empty').textContent = showsEmpty ? 'Hide Empty Fields' : 'Show Empty Fields';
  showRecords();
});
