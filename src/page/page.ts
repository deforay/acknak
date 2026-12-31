import type { ConnectionState, HowToSend, InstrumentSettings, LogEntry, Protocol, Run, SavedMessage, SimulatorApi, TypeInfo } from '../shared';

declare const simulator: SimulatorApi;

const MOST_ENTRIES = 500;
const PROTOCOLS: Record<Protocol, string> = { 'hl7': 'HL7', 'astm-checksum': 'ASTM with checksum', 'astm-nonchecksum': 'ASTM without checksum' };
const STATES: Record<ConnectionState, string> = { stopped: 'Stopped', waiting: 'Waiting for a connection', connected: 'Connected' };
const ICONS = { sent: 'arrow-right', received: 'arrow-left', info: 'info', ok: 'check-circle', problem: 'warning-circle' };

const byId = <Kind extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as Kind;
const text = byId<HTMLTextAreaElement>('text');
const entries = byId<HTMLOListElement>('entries');
const wire = byId<HTMLDivElement>('wire');

let instruments: InstrumentSettings[] = [];
let messages: SavedMessage[] = [];
let types: TypeInfo[] = [];
let selected: InstrumentSettings | undefined;
const states = new Map<string, ConnectionState>();
const sending = new Set<string>();
const logs = new Map<string, LogEntry[]>();
/** The message that each instrument sent last. */
const lastSent = new Map<string, { message: string; exact: boolean }>();

const stateOf = (id: string) => states.get(id) ?? 'stopped';
const typeOf = (id: string) => types.find(type => type.id === id) ?? types.at(-1)!;

function element<Name extends keyof HTMLElementTagNameMap>(name: Name, className = '', content = ''): HTMLElementTagNameMap[Name] {
  const made = document.createElement(name);
  made.className = className;
  made.textContent = content;
  return made;
}
const icon = (name: string) => {
  const made = element('i', `ph ph-${name}`);
  made.ariaHidden = 'true';
  return made;
};
const options = (values: [string, string][]) => values.map(([value, label]) => new Option(label, value));

// ---- Saving ----

let saveTimer: number | undefined;
function saveInstruments(): Promise<void> {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  return simulator.saveInstruments(instruments);
}
/** Typing saves after a short pause, not at each letter. */
function saveSoon(): void {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saveInstruments(), 400);
}
window.addEventListener('beforeunload', () => { if (saveTimer) void saveInstruments(); });

// ---- The list ----

const cards = new Map<string, HTMLButtonElement>();
function showList(): void {
  cards.clear();
  byId('instruments').replaceChildren(...instruments.map(instrument => {
    const card = element('button', 'card');
    card.type = 'button';
    card.append(element('span', 'dot'), element('strong', '', instrument.name), element('small', '', `${PROTOCOLS[instrument.protocol].split(' ')[0]}, port ${instrument.port}`));
    const busy = icon('paper-plane-tilt');
    busy.classList.add('busy');
    card.append(busy);
    card.addEventListener('click', () => select(instrument));
    cards.set(instrument.id, card);
    return card;
  }));
  instruments.forEach(({ id }) => showState(id));
  if (instruments.length === 0) for (const id of ['start-all', 'stop-all', 'send-all']) byId<HTMLButtonElement>(id).disabled = true;
}

function showState(id: string): void {
  const state = stateOf(id);
  const card = cards.get(id);
  if (card) {
    card.className = `card ${state}${sending.has(id) ? ' sending' : ''}`;
    card.title = STATES[state];
    card.setAttribute('aria-current', String(id === selected?.id));
  }
  byId<HTMLButtonElement>('start-all').disabled = instruments.every(instrument => stateOf(instrument.id) !== 'stopped');
  byId<HTMLButtonElement>('stop-all').disabled = instruments.every(instrument => stateOf(instrument.id) === 'stopped');
  byId<HTMLButtonElement>('send-all').disabled = !instruments.some(instrument => stateOf(instrument.id) === 'connected');
  if (id !== selected?.id) return;

  wire.className = `wire ${state}`;
  byId('state').textContent = STATES[state];
  const toggle = byId('toggle');
  toggle.replaceChildren(icon(state === 'stopped' ? 'play' : 'stop'), state === 'stopped' ? 'Start' : 'Stop');
  toggle.classList.toggle('primary', state === 'stopped');
  const busy = sending.has(id);
  byId('instrument').classList.toggle('sending', busy);
  const send = byId<HTMLButtonElement>('send');
  send.disabled = busy || state !== 'connected';
  send.title = state === 'connected' ? '' : 'Start the instrument first, and wait until it is connected';
  send.lastElementChild!.textContent = busy ? 'Sending' : 'Send';
}

// ---- One instrument ----

function select(instrument: InstrumentSettings | undefined): void {
  const before = selected?.id;
  selected = instrument;
  byId('empty').hidden = instruments.length > 0;
  byId('instrument').hidden = !instrument;
  if (before) showState(before);
  if (!instrument) return;

  byId('name').textContent = instrument.name;
  byId('address').textContent = [
    typeOf(instrument.type).name, PROTOCOLS[instrument.protocol],
    instrument.mode === 'client' ? `connects to ${instrument.host}:${instrument.port}` : `waits on port ${instrument.port}`
  ].join(' · ');
  const { tests } = typeOf(instrument.type);
  byId<HTMLSelectElement>('test').replaceChildren(...tests.map(({ name }) => new Option(name)));
  byId('test-field').hidden = tests.length < 2;
  showResults();
  // Only for ASTM. A message that is sent exactly as it is keeps its own checksums.
  byId('checksum-field').hidden = instrument.protocol === 'hl7';
  byId<HTMLSelectElement>('checksum').value = instrument.protocol;
  byId<HTMLSelectElement>('how').querySelector<HTMLOptionElement>('[value=checksum]')!.disabled = instrument.protocol !== 'astm-checksum';
  if (byId<HTMLSelectElement>('how').selectedOptions[0]?.disabled) byId<HTMLSelectElement>('how').value = 'normal';
  text.value = instrument.message;
  byId('exact').checked = instrument.exact;
  text.setSelectionRange(0, 0);
  void checkMessage();
  void explainField();
  showLog();
  showState(instrument.id);
}

function showResults(): void {
  const test = typeOf(selected!.type).tests.find(({ name }) => name === byId<HTMLSelectElement>('test').value)!;
  byId('results').replaceChildren(...test.results.map(result => new Option(result)));
  byId('result').value = test.results[0];
}

// ---- The field at the cursor ----

let explained = 0;
async function explainField(): Promise<void> {
  const mine = ++explained;
  const found = text.value ? await simulator.explain(text.value, text.selectionStart) : null;
  if (mine !== explained) return;
  const line = byId('field-text');
  byId('field-more').hidden = !found;
  byId('field-list').hidden = !found || byId('field-more').getAttribute('aria-expanded') !== 'true';
  if (!found) {
    line.replaceChildren(icon('cursor-text'), ' Put the cursor in a field to see what it is.');
    return;
  }
  const field = found.fields[found.field];
  line.replaceChildren(
    element('strong', 'record', found.record), ` ${found.recordName} `, icon('caret-right'), ' ',
    ...(found.field === 0 ? [] : [element('strong', 'record', field.id), ` ${field.name}: `]),
    element('span', field.value ? 'value' : 'none', field.value || 'empty'),
    field.meaning ? ` (${field.meaning})` : '', element('small', '', found.part)
  );
  if (byId('field-list').hidden) return;
  byId('field-list').replaceChildren(...found.fields.map((other, index) => {
    const row = element('li', other.value ? '' : 'none');
    if (index === found.field) row.setAttribute('aria-current', 'true');
    const button = element('button');
    button.type = 'button';
    button.append(element('b', '', other.id), element('span', '', other.name), element('code', '', `${other.value || 'empty'}${other.meaning ? ` (${other.meaning})` : ''}`));
    button.addEventListener('click', () => {
      text.focus();
      text.setSelectionRange(other.place, other.place);
      void explainField();
    });
    row.append(button);
    return row;
  }));
  byId('field-list').querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
}
// Also when the cursor moves with the keyboard or the mouse
document.addEventListener('selectionchange', () => { if (document.activeElement === text) void explainField(); });
byId('field-more').addEventListener('click', () => {
  const open = byId('field-more').getAttribute('aria-expanded') !== 'true';
  byId('field-more').setAttribute('aria-expanded', String(open));
  void explainField();
});

let checked = 0;
async function checkMessage(notice = ''): Promise<void> {
  const mine = ++checked;
  const instrument = selected!;
  const message = text.value;
  const { problems, framed } = message.trim() ? await simulator.check(message, instrument.protocol) : { problems: [], framed: false };
  // A newer check has started since
  if (mine !== checked) return;
  byId('exact-field').hidden = !framed;
  showChecksum();
  byId('problems').replaceChildren(...[...(notice ? [notice] : []), ...problems].map(problem => {
    const line = element('li');
    line.append(icon(problem === notice ? 'info' : 'warning'), element('span', '', problem));
    return line;
  }));
}

function showChecksum(): void {
  const field = byId<HTMLSelectElement>('checksum');
  const exact = selected!.exact && !byId('exact-field').hidden;
  field.disabled = exact;
  field.title = exact ? 'A message that is sent exactly as it is keeps its own checksums' : 'Use the same setting in the LIS';
}

function setMessage(message: string, exact = false, notice = ''): void {
  selected!.message = text.value = message;
  selected!.exact = byId('exact').checked = exact;
  text.setSelectionRange(0, 0);
  text.scrollTop = 0;
  void explainField();
  saveSoon();
  void checkMessage(notice);
}

async function send(instrument: InstrumentSettings, how: HowToSend): Promise<void> {
  lastSent.set(instrument.id, { message: instrument.message, exact: instrument.exact });
  const outcome = await simulator.send(instrument.id, instrument.message, instrument.exact, how);
  if (outcome.ok || instrument !== selected) return;
  wire.classList.add('failed');
  setTimeout(() => wire.classList.remove('failed'), 900);
}

// ---- The conversation ----

// Control characters, with the frame number after STX and the checksum after ETX
const CODES = /(<STX>[0-7]?|<(?:ETX|ETB)>(?:[0-9A-F]{2})?|<[A-Z]{2,3}>|<[01][0-9a-f]>)/;
const withoutCodes = (content: string) => content.split(CODES).filter((_piece, index) => index % 2 === 0).join('').trim();
/** A line with nothing but control characters. A refusal (NAK) always shows. */
const onlyCodes = ({ kind, text: content }: LogEntry) => (kind === 'sent' || kind === 'received') && !withoutCodes(content) && !content.includes('<NAK>');
const timeOf = (at: number) => `${new Date(at).toLocaleTimeString('en-GB')}.${String(new Date(at).getMilliseconds()).padStart(3, '0')}`;

let showsCodes = localStorage.getItem('codes') !== 'hidden';
function showCodes(): void {
  document.body.classList.toggle('no-codes', !showsCodes);
  byId('codes').setAttribute('aria-pressed', String(showsCodes));
  entries.scrollTop = entries.scrollHeight;
}

/** The log as text, as it is on the screen. */
function logText(log: LogEntry[]): string {
  const signs = { sent: '->', received: '<-', info: '--', ok: 'OK', problem: '!!' };
  return log.filter(entry => showsCodes || !onlyCodes(entry)).map(entry => {
    const content = showsCodes || entry.text.includes('<NAK>') ? entry.text : withoutCodes(entry.text);
    return `${timeOf(entry.at)} ${signs[entry.kind]} ${content.trimEnd().replace(/\n/g, '\n                ')}`;
  }).join('\n') + '\n';
}

async function copyLog(log: LogEntry[], button: HTMLElement): Promise<void> {
  if (log.length === 0) return;
  await simulator.copy(logText(log));
  const label = button.querySelector('span')!;
  label.textContent = 'Copied';
  setTimeout(() => { label.textContent = 'Copy'; }, 1200);
}

function entryLine(entry: LogEntry, isNew: boolean): HTMLLIElement {
  const { at, kind, text: content } = entry;
  const line = element('li', `${kind}${isNew ? ' new' : ''}${onlyCodes(entry) ? ' codes-only' : ''}`);
  const span = element('span');
  // The names of control characters are less important than the message
  const refused = content.includes('<NAK>');
  content.split(CODES).forEach((piece, index) => span.append(index % 2 && !refused ? element('b', '', piece) : piece));
  line.append(element('time', '', timeOf(at)), icon(ICONS[kind]), span);
  return line;
}

function showLog(): void {
  entries.replaceChildren(...(logs.get(selected!.id) ?? []).map(entry => entryLine(entry, false)));
  entries.scrollTop = entries.scrollHeight;
}

function addToLog(news: LogEntry[]): void {
  // A person who reads older lines stays there
  const follows = entries.scrollHeight - entries.scrollTop - entries.clientHeight < 40;
  entries.append(...news.slice(-MOST_ENTRIES).map(entry => entryLine(entry, news.length < 30)));
  while (entries.childElementCount > MOST_ENTRIES) entries.firstElementChild!.remove();
  if (follows) entries.scrollTop = entries.scrollHeight;
}

const calm = matchMedia('(prefers-reduced-motion: reduce)');
function travel(direction: 'out' | 'in'): void {
  if (calm.matches) return;
  const dot = wire.querySelector<HTMLElement>(`.travel.${direction}`)!;
  if (dot.getAnimations().length) return;
  const length = dot.parentElement!.clientWidth;
  const [from, to] = direction === 'out' ? [-40, length] : [length, -40];
  dot.animate([{ transform: `translateX(${from}px)`, opacity: 1 }, { transform: `translateX(${to}px)`, opacity: 1 }], { duration: 380, easing: 'ease-in-out' });
}

simulator.onUpdates(updates => {
  const news: LogEntry[] = [];
  const changed = new Set<string>();
  for (const update of updates) {
    if ('state' in update) {
      states.set(update.id, update.state);
      changed.add(update.id);
    } else if ('sending' in update) {
      if (update.sending) sending.add(update.id); else sending.delete(update.id);
      changed.add(update.id);
    } else {
      const log = logs.get(update.id) ?? [];
      logs.set(update.id, log);
      log.push(update.log);
      if (log.length > MOST_ENTRIES) log.shift();
      if (update.id === selected?.id) news.push(update.log);
    }
  }
  changed.forEach(showState);
  if (news.length === 0) return;
  addToLog(news);
  if (news.some(({ kind }) => kind === 'sent')) travel('out');
  if (news.some(({ kind }) => kind === 'received')) travel('in');
});

// ---- Saved runs ----

const runs = byId<HTMLDialogElement>('runs');
let opened: { id: string; run: Run } | null = null;

async function openRun(id: string): Promise<void> {
  opened = { id, run: await simulator.openRun(id) };
  byId('run-entries').replaceChildren(...opened.run.log.map(entry => entryLine(entry, false)));
  for (const button of byId('run-list').children) button.setAttribute('aria-current', String((button as HTMLElement).dataset.id === id));
}

async function showRuns(): Promise<void> {
  const list = await simulator.runs();
  opened = null;
  byId('no-runs').hidden = list.length > 0;
  byId('run-view').hidden = list.length === 0;
  byId('run-list').replaceChildren(...list.map(run => {
    const button = element('button');
    button.type = 'button';
    button.dataset.id = run.id;
    button.append(element('strong', '', run.name), element('small', '', run.instrument), element('small', '', new Date(run.savedAt).toLocaleString('en-GB')));
    button.addEventListener('click', () => void openRun(run.id));
    return button;
  }));
  if (list.length) await openRun(list[0].id);
}

byId('save-run').addEventListener('click', async () => {
  const instrument = selected!;
  const log = [...logs.get(instrument.id) ?? []];
  if (log.length === 0) return;
  const sent = lastSent.get(instrument.id) ?? { message: instrument.message, exact: instrument.exact };
  const run = { savedAt: Date.now(), instrument: instrument.name, protocol: instrument.protocol, log, ...sent };
  const name = await ask('Save Run', 'Saves the message that was sent last and the conversation, on this computer only. The file is not encrypted.', 'Save', `${instrument.name} ${timeOf(run.savedAt).slice(0, 5)}`);
  if (name) await simulator.saveRun({ name, ...run });
});
byId('open-runs').addEventListener('click', () => { runs.showModal(); void showRuns(); });
byId('close-runs').addEventListener('click', () => runs.close());
byId('run-folder').addEventListener('click', () => void simulator.showRunFolder());
byId('copy-run').addEventListener('click', () => { if (opened) void copyLog(opened.run.log, byId('copy-run')); });
byId('use-run').addEventListener('click', () => {
  if (!opened) return;
  const { message, exact, name } = opened.run;
  runs.close();
  setMessage(message, exact, `This is the message of the saved run ${name}.`);
});
byId('remove-run').addEventListener('click', async () => {
  if (!opened || await ask('Delete Run', `Delete the saved run ${opened.run.name}?`, 'Delete') === null) return;
  await simulator.removeRun(opened.id);
  await showRuns();
});

// ---- Settings of an instrument ----

const settings = byId<HTMLDialogElement>('settings');
let edited: InstrumentSettings | null = null;

function openSettings(instrument: InstrumentSettings | null): void {
  edited = instrument;
  byId('settings-title').textContent = instrument ? 'Instrument Settings' : 'Add Instrument';
  byId('set-save').textContent = instrument ? 'Save' : 'Add';
  byId('remove').hidden = !instrument;
  byId<HTMLSelectElement>('set-type').replaceChildren(...options(types.map(({ id, name }) => [id, name])));
  byId<HTMLSelectElement>('set-type').value = instrument?.type ?? types[0].id;
  byId('set-name').value = instrument?.name ?? freeName();
  byId<HTMLSelectElement>('set-mode').value = instrument?.mode ?? 'client';
  byId('set-host').value = instrument?.host ?? '127.0.0.1';
  byId('set-port').value = String(instrument?.port ?? Math.max(5000, ...instruments.map(({ port }) => port)) + 1);
  showProtocols(instrument?.protocol);
  showAddressHelp();
  settings.showModal();
}

function freeName(): string {
  const name = typeOf(byId<HTMLSelectElement>('set-type').value).name;
  for (let number = 1; ; number++) {
    const free = number === 1 ? name : `${name} ${number}`;
    if (!instruments.some(instrument => instrument !== edited && instrument.name === free)) return free;
  }
}

function showProtocols(protocol?: Protocol): void {
  const { protocols } = typeOf(byId<HTMLSelectElement>('set-type').value);
  const field = byId<HTMLSelectElement>('set-protocol');
  field.replaceChildren(...options(protocols.map(name => [name, PROTOCOLS[name]])));
  field.value = protocol && protocols.includes(protocol) ? protocol : protocols[0];
}

function showAddressHelp(): void {
  const client = byId<HTMLSelectElement>('set-mode').value === 'client';
  byId('host-label').textContent = client ? 'Address of the LIS' : 'Wait on address';
  byId('set-help').textContent = client
    ? 'Use 127.0.0.1 if the LIS runs on this computer. Use a test installation: the LIS saves these results as real ones.'
    : 'Use 127.0.0.1 if the LIS runs on this computer. Use 0.0.0.0 to let a LIS on another computer connect.';
}

byId<HTMLSelectElement>('set-type').addEventListener('change', () => {
  // A name that a person typed stays
  if (types.some(({ name }) => byId('set-name').value.startsWith(name))) byId('set-name').value = freeName();
  showProtocols();
});
byId<HTMLSelectElement>('set-mode').addEventListener('change', showAddressHelp);
byId('cancel').addEventListener('click', () => settings.close('cancel'));
settings.querySelector('form')!.addEventListener('submit', async event => {
  event.preventDefault();
  const changes = {
    name: byId('set-name').value.trim() || freeName(),
    type: byId<HTMLSelectElement>('set-type').value,
    protocol: byId<HTMLSelectElement>('set-protocol').value as Protocol,
    mode: byId<HTMLSelectElement>('set-mode').value as 'client' | 'server',
    host: byId('set-host').value.trim(),
    port: Number(byId('set-port').value)
  };
  const instrument = edited ?? { id: crypto.randomUUID(), message: '', exact: false, ...changes };
  const other = edited && (edited.type !== changes.type || edited.protocol !== changes.protocol);
  const moved = edited && (edited.mode !== changes.mode || edited.host !== changes.host || edited.port !== changes.port);
  Object.assign(instrument, changes);
  if (!edited) instruments.push(instrument);
  settings.close();
  showList();
  select(instrument);
  if (!edited || (other && !instrument.message)) await createMessage();
  await saveInstruments();
  if (moved && stateOf(instrument.id) !== 'stopped') await simulator.start(instrument.id);
});
byId('remove').addEventListener('click', async () => {
  const removed = edited!;
  settings.close();
  if (await ask('Delete Instrument', `Delete ${removed.name} and its message? Saved messages stay.`, 'Delete') === null) return;
  const position = instruments.indexOf(removed);
  instruments.splice(position, 1);
  [states, logs, lastSent].forEach(map => map.delete(removed.id));
  selected = undefined;
  showList();
  select(instruments[Math.min(position, instruments.length - 1)]);
  await saveInstruments();
});

/** Asks a question, or for a name. Null means Cancel. */
function ask(title: string, question: string, button: string, name?: string): Promise<string | null> {
  const dialog = byId<HTMLDialogElement>('ask');
  byId('ask-title').textContent = title;
  byId('ask-text').textContent = question;
  byId('ask-ok').textContent = button;
  byId('ask-field').hidden = name === undefined;
  byId('ask-name').required = name !== undefined;
  byId('ask-name').value = name ?? '';
  dialog.returnValue = '';
  byId('ask-ok').setAttribute('value', 'ok');
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () =>
    resolve(dialog.returnValue === 'ok' ? byId('ask-name').value.trim() : null), { once: true }));
}
byId('ask-cancel').addEventListener('click', () => byId<HTMLDialogElement>('ask').close(''));

// ---- Messages ----

async function createMessage(): Promise<void> {
  const time = byId('time').value;
  setMessage(await simulator.sample(selected!.type, selected!.protocol, {
    sampleId: byId('sample-id').value.trim(), count: Number(byId('count').value), test: byId<HTMLSelectElement>('test').value,
    result: byId('result').value.trim(), time: time ? new Date(time).getTime() : Date.now()
  }));
}

function showMessages(): void {
  const list = byId<HTMLSelectElement>('saved');
  list.replaceChildren(new Option(messages.length ? 'Saved messages' : 'No saved messages', ''), ...messages.map(({ name }) => new Option(name)));
  list.disabled = messages.length === 0;
  byId<HTMLButtonElement>('forget').disabled = true;
}

byId('sample').addEventListener('submit', event => { event.preventDefault(); void createMessage(); });
byId<HTMLSelectElement>('test').addEventListener('change', showResults);
// The whole list of results opens again, not only the ones that match the field
byId('result').addEventListener('focus', event => (event.target as HTMLInputElement).select());
let checkTimer: number | undefined;
text.addEventListener('input', () => {
  selected!.message = text.value;
  saveSoon();
  clearTimeout(checkTimer);
  checkTimer = setTimeout(() => void checkMessage(), 200);
});
text.addEventListener('paste', event => {
  const pasted = event.clipboardData?.getData('text/plain') ?? '';
  // A text field drops or hides control characters, so they are pasted by name
  if (!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(pasted)) return;
  event.preventDefault();
  void simulator.readable(pasted).then(readable => {
    text.setRangeText(readable, text.selectionStart, text.selectionEnd, 'end');
    setMessage(text.value, true);
  });
});
byId('exact').addEventListener('change', () => {
  selected!.exact = byId('exact').checked;
  saveSoon();
  showChecksum();
});
byId<HTMLSelectElement>('checksum').addEventListener('change', async () => {
  selected!.protocol = byId<HTMLSelectElement>('checksum').value as Protocol;
  // The main program reads the protocol from the saved settings
  await saveInstruments();
  select(selected);
});
byId('clean').addEventListener('click', async () => {
  if (!text.value.trim()) return;
  setMessage(await simulator.withoutPersonalData(text.value), false, 'Sample IDs are replaced, and names are removed. Read the text: comments can still contain a name.');
});
byId('open-file').addEventListener('click', async () => {
  const file = await simulator.openFile();
  if (!file) return;
  if ('problem' in file) void checkMessage(file.problem);
  else setMessage(file.text, /<(STX|VT|ENQ)>/.test(file.text));
});
byId<HTMLSelectElement>('saved').addEventListener('change', () => {
  const message = messages[byId<HTMLSelectElement>('saved').selectedIndex - 1];
  byId<HTMLButtonElement>('forget').disabled = !message;
  if (message) setMessage(message.text, message.exact);
});
byId('save').addEventListener('click', async () => {
  if (!text.value.trim()) return;
  const saved = { text: text.value, exact: selected!.exact };
  const name = await ask('Save Message', 'The message stays on this computer only. A saved message with the same name is replaced.', 'Save', byId<HTMLSelectElement>('saved').value);
  if (!name) return;
  messages = [...messages.filter(message => message.name !== name), { name, ...saved }]
    .sort((one, other) => one.name.localeCompare(other.name));
  await simulator.saveMessages(messages);
  showMessages();
  byId<HTMLSelectElement>('saved').value = name;
  byId<HTMLButtonElement>('forget').disabled = false;
});
byId('forget').addEventListener('click', async () => {
  const name = byId<HTMLSelectElement>('saved').value;
  if (!name || await ask('Delete Message', `Delete the saved message ${name}?`, 'Delete') === null) return;
  messages = messages.filter(message => message.name !== name);
  await simulator.saveMessages(messages);
  showMessages();
});

// ---- Buttons ----

byId('add').addEventListener('click', () => openSettings(null));
byId('add-first').addEventListener('click', () => openSettings(null));
byId('edit').addEventListener('click', () => openSettings(selected!));
byId('toggle').addEventListener('click', () => void (stateOf(selected!.id) === 'stopped' ? simulator.start(selected!.id) : simulator.stop(selected!.id)));
byId('start-all').addEventListener('click', () => instruments.filter(({ id }) => stateOf(id) === 'stopped').forEach(({ id }) => void simulator.start(id)));
byId('stop-all').addEventListener('click', () => instruments.forEach(({ id }) => void simulator.stop(id)));
byId('send').addEventListener('click', () => void send(selected!, byId<HTMLSelectElement>('how').value as HowToSend));
byId('send-all').addEventListener('click', () => instruments
  .filter(({ id }) => stateOf(id) === 'connected' && !sending.has(id)).forEach(instrument => void send(instrument, 'normal')));
byId('codes').addEventListener('click', () => {
  showsCodes = !showsCodes;
  localStorage.setItem('codes', showsCodes ? 'shown' : 'hidden');
  showCodes();
});
byId('copy').addEventListener('click', () => void copyLog(logs.get(selected!.id) ?? [], byId('copy')));
byId('clear').addEventListener('click', () => { logs.delete(selected!.id); entries.replaceChildren(); });

showCodes();
byId('sample-id').value = 'SIM-0001';
const start = await simulator.load();
({ instruments, messages, types } = start);
Object.entries(start.states).forEach(([id, state]) => states.set(id, state));
showMessages();
showList();
select(instruments[0]);
