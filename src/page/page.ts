import type { ConnectionState, HowToAnswer, HowToSend, InstrumentSettings, LogEntry, MessageType, Order, Protocol, Role, Run, SavedMessage, Theme, TypeInfo } from '../shared';
import { byId, element, fieldRow, icon, problemLine } from './dom.js';
import { openReader } from './reader.js';
import { MessageScreen } from './screen.js';

const MOST_ENTRIES = 500;
const MOST_RECEIVED = 50;
const PROTOCOLS: Record<Protocol, string> = { 'hl7': 'HL7', 'astm-checksum': 'ASTM with checksum', 'astm-nonchecksum': 'ASTM without checksum' };
const STATES: Record<ConnectionState, string> = { stopped: 'Off', waiting: 'Waiting', connected: 'Connected' };

const text = byId<HTMLTextAreaElement>('text');
const entries = byId<HTMLOListElement>('entries');
const screen = new MessageScreen(text, byId<HTMLPreElement>('ink'), 'edit');

let instruments: InstrumentSettings[] = [];
let messages: SavedMessage[] = [];
let types: TypeInfo[] = [];
let selected: InstrumentSettings | undefined;
const states = new Map<string, ConnectionState>();
const sending = new Set<string>();
const logs = new Map<string, LogEntry[]>();
/** What each host received, the newest first. */
const inboxes = new Map<string, { at: number; text: string }[]>();
/** The message that each analyzer sent last. */
const lastSent = new Map<string, { message: string; exact: boolean }>();

const stateOf = (id: string) => states.get(id) ?? 'stopped';
const typeOf = (id: string) => types.find(type => type.id === id) ?? types.at(-1)!;

const isHost = (instrument = selected) => instrument?.role === 'host';
const chosen = (name: string) => document.querySelector<HTMLInputElement>(`input[name=${name}]:checked`)?.value;
const choose = (name: string, value: string) => { document.querySelector<HTMLInputElement>(`input[name=${name}][value=${value}]`)!.checked = true; };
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

// ---- The devices ----

const devices = new Map<string, HTMLElement>();
const addButton = byId('add');
function showDevices(): void {
  devices.clear();
  byId('devices').hidden = instruments.length === 0;
  byId('devices').replaceChildren(...instruments.map(instrument => {
    const device = element('article', 'device');
    const pick = element('button', 'pick');
    pick.type = 'button';
    pick.append(icon(isHost(instrument) ? 'hard-drives' : 'microscope'), element('strong', '', instrument.name));
    pick.addEventListener('click', () => select(instrument));
    const power = element('button', 'power');
    power.type = 'button';
    power.setAttribute('role', 'switch');
    power.ariaLabel = `${instrument.name} on`;
    power.addEventListener('click', () => void (stateOf(instrument.id) === 'stopped' ? simulator.start(instrument.id) : simulator.stop(instrument.id)));
    const edit = element('button', 'edit');
    edit.type = 'button';
    edit.ariaLabel = edit.title = 'Connection Settings';
    edit.append(icon('gear-six'));
    edit.addEventListener('click', () => openSettings(instrument));
    const display = element('div', 'display');
    const client = instrument.mode === 'client';
    const mode = element('span', 'mode');
    mode.append(icon(client ? 'plug' : 'broadcast'), ` ${client ? 'TCP client' : 'TCP server'}`);
    const address = element('span', 'address', `${instrument.host.includes(':') ? `[${instrument.host}]` : instrument.host}:${instrument.port}`);
    address.title = `${client ? 'Connects to' : 'Waits on'} ${instrument.host}, port ${instrument.port}`;
    display.append(element('span', 'led'), element('span', 'state'), address, element('span', '', isHost(instrument) ? 'Host' : 'Analyzer'), mode, element('span', '', PROTOCOLS[instrument.protocol].split(' ')[0]));
    const track = element('div', 'track');
    track.append(element('div', 'travel out'), element('div', 'travel in'));
    device.append(pick, edit, power, display, track);
    devices.set(instrument.id, device);
    return device;
  }), addButton);
  instruments.forEach(({ id }) => showState(id));
  showAllButtons();
}

/** With one connection, its own switch and Send are enough. */
function showAllButtons(): void {
  const runs = instruments.some(({ id }) => stateOf(id) !== 'stopped');
  const analyzers = instruments.filter(instrument => !isHost(instrument));
  byId('start-all').hidden = instruments.length < 2 || runs;
  byId('stop-all').hidden = instruments.length < 2 || !runs;
  byId('send-all').hidden = analyzers.length < 2;
  byId<HTMLButtonElement>('send-all').disabled = !analyzers.some(({ id }) => stateOf(id) === 'connected');
}

function showState(id: string): void {
  const state = stateOf(id);
  const device = devices.get(id);
  const failed = state === 'stopped' && logs.get(id)?.at(-1)?.kind === 'problem';
  if (device) {
    device.className = `device ${state}${isHost(instruments.find(instrument => instrument.id === id)) ? ' host' : ''}`;
    device.setAttribute('aria-current', String(id === selected?.id));
    device.querySelector('.power')!.setAttribute('aria-checked', String(state !== 'stopped'));
    device.querySelector('.state')!.textContent = sending.has(id) ? 'Sending' : failed ? 'Cannot start' : STATES[state];
    device.classList.toggle('failed', failed);
  }
  showAllButtons();
  if (id !== selected?.id) return;
  if (ordering.open) showOrders();
  const busy = sending.has(id);
  byId('bench').classList.toggle('sending', busy);
  const send = byId<HTMLButtonElement>('send');
  send.disabled = busy || state !== 'connected';
  send.title = state === 'connected' ? '' : 'Switch the analyzer on first, and wait until it is connected';
  send.lastElementChild!.textContent = busy ? 'Sending' : 'Send';
}

// ---- One connection ----

function select(instrument: InstrumentSettings | undefined): void {
  const before = selected?.id;
  selected = instrument;
  byId('empty').hidden = instruments.length > 0;
  byId('bench').hidden = !instrument;
  if (before) showState(before);
  if (!instrument) return;

  const host = isHost();
  byId('message-title').textContent = host ? 'Received' : 'Message';
  for (const id of ['create', 'open', 'clean', 'how', 'send']) byId(id).hidden = host;
  for (const id of ['received', 'answer']) byId(id).hidden = !host;
  byId('orders').hidden = !host || instrument.protocol === 'hl7';
  text.readOnly = host;
  text.placeholder = host ? 'Waiting for a message from an analyzer.' : 'Select Create to make a message, or type or paste your own message here.';
  byId('checksum').hidden = instrument.protocol === 'hl7';
  if (instrument.protocol !== 'hl7') byId('checksum').value = instrument.protocol;
  if (host) {
    byId<HTMLSelectElement>('answer').value = instrument.answer;
    showReceived();
  } else {
    const { tests } = typeOf(instrument.type);
    byId<HTMLSelectElement>('test').replaceChildren(...tests.map(({ name }) => new Option(name)));
    byId('test-field').hidden = tests.length < 2;
    showResults();
    showFaults();
    byId('exact').checked = instrument.exact;
    showText(instrument.message);
  }
  showLog();
  showState(instrument.id);
}

/** Only ASTM has frame numbers, and not every ASTM connection has checksums. */
function showFaults(): void {
  const how = byId<HTMLSelectElement>('how');
  how.querySelector<HTMLOptionElement>('[value=checksum]')!.disabled = selected!.protocol !== 'astm-checksum';
  how.querySelector<HTMLOptionElement>('[value=number]')!.disabled = selected!.protocol === 'hl7';
  if (how.selectedOptions[0]?.disabled) how.value = 'normal';
}

/** Puts a text on the screen, with the cursor at its start. */
function showText(value: string): void {
  text.value = value;
  text.setSelectionRange(0, 0);
  text.scrollTop = text.scrollLeft = 0;
  screen.show();
  void checkMessage();
  void explainField();
}

function showReceived(position = 0): void {
  const inbox = inboxes.get(selected!.id) ?? [];
  const list = byId<HTMLSelectElement>('received');
  list.hidden = inbox.length === 0;
  list.replaceChildren(...inbox.map(({ at }, index) => new Option(`${timeOf(at).slice(0, 8)}${index === 0 ? ', the newest' : ''}`, String(index))));
  list.value = String(position);
  showText(inbox[position]?.text ?? '');
}

function showResults(): void {
  const test = typeOf(selected!.type).tests.find(({ name }) => name === byId<HTMLSelectElement>('test').value)!;
  byId('results').replaceChildren(...test.results.map(result => new Option(result)));
  byId('result').value = test.results[0];
}

// ---- The field at the cursor ----

let explained = 0;
let showsFields = localStorage.getItem('fields') !== 'hidden';
async function explainField(): Promise<void> {
  const mine = ++explained;
  const found = text.value ? await simulator.explain(text.value, text.selectionStart) : null;
  if (mine !== explained) return;
  byId('field-panel').hidden = !text.value;
  byId('field-record').hidden = !found;
  byId('fields').hidden = !found || !showsFields;
  if (!found) {
    screen.mark(null);
    byId('fields').replaceChildren();
    byId('field-now').textContent = 'Put the cursor in a field to see what it is.';
    return;
  }
  const current = found.fields[found.field];
  screen.mark(found);
  byId('field-record').textContent = found.record;
  const more = [current.meaning, found.part].filter(Boolean).join('. ');
  const value = element('span', 'value');
  value.append(element('code', '', current.value || 'empty'), more);
  value.title = current.value;
  byId('field-now').replaceChildren(element('span', 'title', `${found.recordName}, ${current.id} ${current.name}`), value);
  byId('fields').replaceChildren(...found.fields.filter((field, index) => index > 0 && (field.value || field === current)).map(field => {
    const tile = element('li', field.value ? '' : 'none');
    if (field === current) tile.setAttribute('aria-current', 'true');
    const button = fieldRow(field, field.meaning || field.value || 'empty');
    button.title = `${field.name}: ${field.value || 'empty'}`;
    button.addEventListener('click', () => {
      screen.goTo(field.place);
      void explainField();
    });
    tile.append(button);
    return tile;
  }));
  byId('fields').querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
}
// Also when the cursor moves with the keyboard or the mouse
document.addEventListener('selectionchange', () => { if (document.activeElement === text) void explainField(); });
function showFieldsButton(): void {
  const button = byId('hide-fields');
  button.setAttribute('aria-expanded', String(showsFields));
  button.ariaLabel = button.title = showsFields ? 'Hide the fields, for more space for the message' : 'Show the fields';
  button.replaceChildren(icon(showsFields ? 'caret-down' : 'caret-up'));
}
byId('hide-fields').addEventListener('click', () => {
  showsFields = !showsFields;
  localStorage.setItem('fields', showsFields ? 'shown' : 'hidden');
  showFieldsButton();
  void explainField();
});
showFieldsButton();

// ---- The two views ----

function showView(view: 'connections' | 'reader', message?: string): void {
  choose('view', view);
  document.body.classList.toggle('reading', view === 'reader');
  if (view === 'reader') openReader(message);
}
document.querySelectorAll<HTMLInputElement>('input[name=view]').forEach(field => field.addEventListener('change', () => showView(field.value as 'connections' | 'reader')));
byId('read-this').addEventListener('click', () => showView('reader', text.value));

let checked = 0;
async function checkMessage(notice = ''): Promise<void> {
  const mine = ++checked;
  const instrument = selected!;
  const message = text.value;
  const { problems, framed } = message.trim() ? await simulator.check(message, instrument.protocol) : { problems: [], framed: false };
  // A newer check has started since
  if (mine !== checked) return;
  byId('exact-field').hidden = !framed || isHost();
  showChecksum();
  byId('problems').replaceChildren(...(notice ? [problemLine(notice, true)] : []), ...problems.map(problem => problemLine(problem)));
}

/** A message that is sent exactly as it is keeps its own checksums. */
function showChecksum(): void {
  const exact = !isHost() && selected!.exact && !byId('exact-field').hidden;
  byId('checksum').disabled = exact;
  byId('checksum').title = exact ? 'A message that is sent exactly as it is keeps its own checksums' : 'Use the same setting on the other side';
}

function setMessage(message: string, exact = false, notice = ''): void {
  selected!.message = message;
  selected!.exact = byId('exact').checked = exact;
  showText(message);
  saveSoon();
  if (notice) void checkMessage(notice);
}

async function send(instrument: InstrumentSettings, how: HowToSend): Promise<void> {
  lastSent.set(instrument.id, { message: instrument.message, exact: instrument.exact });
  await simulator.send(instrument.id, instrument.message, instrument.exact, how);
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
  button.classList.add('done');
  setTimeout(() => { label.textContent = 'Copy'; button.classList.remove('done'); }, 1200);
}

function entryLine(entry: LogEntry, isNew: boolean): HTMLLIElement {
  const { at, kind, text: content, step } = entry;
  const only = onlyCodes(entry);
  const refused = content.includes('<NAK>') || /^A[ER] /.test(step ?? '');
  const line = element('li', `${kind}${isNew ? ' new' : ''}${only ? ' codes-only' : ''}${refused ? ' refused' : ''}`);
  const what = element('div');
  if (step) what.append(element('span', 'step', step));
  if (!step || !(only || content === '<NAK>')) {
    const raw = element('span', 'raw');
    // The names of control characters are less important than the message
    content.trimEnd().split(CODES).forEach((piece, index) => raw.append(index % 2 ? element('b', '', piece) : piece));
    what.append(raw);
  }
  const { suggested } = entry;
  if (suggested) {
    const change = element('button', 'change', `Change to ${PROTOCOLS[suggested].split(' ')[0]}`);
    change.type = 'button';
    change.addEventListener('click', () => void changeProtocol(suggested));
    what.append(change);
  }
  line.append(element('time', '', timeOf(at)), element('span', 'who', kind === 'sent' ? 'Sent' : kind === 'received' ? 'Received' : ''), what);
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
function travel(id: string, direction: 'out' | 'in'): void {
  const light = devices.get(id)?.querySelector<HTMLElement>(`.travel.${direction}`);
  if (calm.matches || !light || light.getAnimations().length) return;
  const length = light.parentElement!.clientWidth;
  const [from, to] = direction === 'out' ? [-64, length] : [length, -64];
  light.animate([{ transform: `translateX(${from}px)`, opacity: 1 }, { transform: `translateX(${to}px)`, opacity: 1 }], { duration: 420, easing: 'ease-in-out' });
}

simulator.onUpdates(updates => {
  const news: LogEntry[] = [];
  const changed = new Set<string>();
  for (const update of updates) {
    if ('state' in update) {
      if (update.state === 'connected' && !otherEndIsConnected(update.id)) ping();
      states.set(update.id, update.state);
      changed.add(update.id);
    } else if ('sending' in update) {
      if (update.sending) sending.add(update.id); else sending.delete(update.id);
      changed.add(update.id);
    } else if ('message' in update) {
      const inbox = [{ at: Date.now(), text: update.message }, ...inboxes.get(update.id) ?? []].slice(0, MOST_RECEIVED);
      inboxes.set(update.id, inbox);
      if (update.id !== selected?.id) continue;
      // A person who reads an older message stays there
      const reads = Number(byId<HTMLSelectElement>('received').value || 0);
      if (reads > 0) {
        const place = text.selectionStart;
        showReceived(Math.min(reads + 1, inbox.length - 1));
        text.setSelectionRange(place, place);
      } else showReceived();
    } else {
      if (update.log.kind === 'sent') travel(update.id, 'out');
      if (update.log.kind === 'received') travel(update.id, 'in');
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
  const sent = isHost() ? { message: text.value, exact: false } : lastSent.get(instrument.id) ?? { message: instrument.message, exact: instrument.exact };
  const run = { savedAt: Date.now(), instrument: instrument.name, protocol: instrument.protocol, log, ...sent };
  const name = await ask('Save Run', `Saves the ${isHost() ? 'message that is open' : 'message that was sent last'} and the conversation, on this computer only. The file is not encrypted.`, 'Save', `${instrument.name} ${timeOf(run.savedAt).slice(0, 5)}`);
  if (name) await simulator.saveRun({ name, ...run });
});
byId('open-runs').addEventListener('click', () => {
  byId('use-run').hidden = isHost();
  runs.showModal();
  void showRuns();
});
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

// ---- Settings of a connection ----

const settings = byId<HTMLDialogElement>('settings');
let edited: InstrumentSettings | null = null;
const HOST_NAME = 'Test LIS';
let addresses: string[] = [];
const setRole = () => chosen('role') as Role;
const setMode = () => chosen('mode') as 'client' | 'server';
const nextPort = () => Math.max(5000, ...instruments.map(({ port }) => port)) + 1;

function openSettings(instrument: InstrumentSettings | null): void {
  edited = instrument;
  byId('settings-title').textContent = instrument ? 'Connection Settings' : 'Add Connection';
  byId('set-save').textContent = instrument ? 'Save' : 'Add';
  byId('remove').hidden = !instrument;
  choose('role', instrument?.role ?? 'analyzer');
  byId<HTMLSelectElement>('set-type').replaceChildren(...options(types.map(({ id, name }) => [id, name])));
  byId<HTMLSelectElement>('set-type').value = instrument?.type ?? types[0].id;
  byId('set-name').value = instrument?.name ?? freeName();
  choose('mode', instrument?.mode ?? 'client');
  byId('set-host').value = instrument?.host ?? '127.0.0.1';
  byId('set-host').setAttribute('list', 'own-addresses');
  byId('set-port').value = String(instrument?.port ?? nextPort());
  byId<HTMLSelectElement>('set-message-type').value = instrument?.messageType ?? 'OUL^R22 2.5.1';
  showProtocols(instrument?.protocol);
  showRole();
  settings.showModal();
}

function freeName(name = setRole() === 'host' ? HOST_NAME : typeOf(byId<HTMLSelectElement>('set-type').value).name): string {
  for (let number = 1; ; number++) {
    const free = number === 1 ? name : `${name} ${number}`;
    if (!instruments.some(instrument => instrument !== edited && instrument.name === free)) return free;
  }
}

function showProtocols(protocol?: Protocol): void {
  const protocols = setRole() === 'host' ? Object.keys(PROTOCOLS) as Protocol[] : typeOf(byId<HTMLSelectElement>('set-type').value).protocols;
  const field = byId<HTMLSelectElement>('set-protocol');
  field.replaceChildren(...options(protocols.map(name => [name, PROTOCOLS[name]])));
  field.value = protocol && protocols.includes(protocol) ? protocol : protocols[0];
  showMessageType();
}
/** The other types have the message type of the real instrument. */
function showMessageType(): void {
  byId('message-type-field').hidden = setRole() === 'host' || byId<HTMLSelectElement>('set-type').value !== 'other' || byId<HTMLSelectElement>('set-protocol').value !== 'hl7';
}
byId<HTMLSelectElement>('set-protocol').addEventListener('change', showMessageType);

/** Says what is wrong with the address and the port. */
function showProblem(problem = '', stops = true): void {
  const line = byId('set-problem');
  line.hidden = !problem;
  line.classList.toggle('stops', stops);
  line.replaceChildren(icon('warning'), problem);
}
for (const id of ['set-host', 'set-port']) byId(id).addEventListener('input', () => { showProblem(); showAddressHelp(); });

/** One hint that fits the address in the field. */
function showAddressHelp(): void {
  const host = byId('set-host').value.trim();
  const other = setRole() === 'host' ? 'analyzer' : 'LIS';
  const local = host === '127.0.0.1' || host === 'localhost';
  byId('set-help').textContent = setMode() === 'client'
    ? `The ${other} must be a TCP server. ${local ? `127.0.0.1 is this computer. For another computer, enter its IP address.` : 'Enter the port that it waits on.'}`
    : `The ${other} must be a TCP client. ${local ? 'With 127.0.0.1, only programs on this computer can connect. Use 0.0.0.0 to let other computers connect.'
      : host === '0.0.0.0' ? `It connects to the IP address of this computer${addresses.length ? `: ${addresses.join(', ')}` : ''}.` : `It connects to ${host || 'this address'}.`}`;
}

function showRole(): void {
  const host = setRole() === 'host';
  const other = host ? 'analyzer' : 'LIS';
  byId('type-field').hidden = host;
  byId('role-help').textContent = host ? 'AckNak receives results and answers them, as a LIS does.' : 'AckNak sends results, as a real analyzer does. Use a test installation: the LIS saves these results as real ones.';
  const client = setMode() === 'client';
  byId('host-label').textContent = client ? `Address of the ${other}` : 'Wait on address';
  showAddressHelp();
  byId('own-addresses').replaceChildren(...(client ? ['127.0.0.1'] : ['127.0.0.1', '0.0.0.0', ...addresses]).map(address => new Option(address)));
  showProblem();
}

/** A name that a person typed stays. */
function showFreeName(): void {
  if ([HOST_NAME, ...types.map(({ name }) => name)].some(name => byId('set-name').value.startsWith(name))) byId('set-name').value = freeName();
}
document.querySelectorAll('input[name=role]').forEach(field => field.addEventListener('change', () => {
  // An analyzer usually connects, and a host usually waits
  if (!edited) choose('mode', setRole() === 'host' ? 'server' : 'client');
  showFreeName();
  showProtocols();
  showRole();
}));
byId<HTMLSelectElement>('set-type').addEventListener('change', () => { showFreeName(); showProtocols(); });
document.querySelectorAll('input[name=mode]').forEach(field => field.addEventListener('change', showRole));
byId('cancel').addEventListener('click', () => settings.close('cancel'));
settings.querySelector('form')!.addEventListener('submit', async event => {
  event.preventDefault();
  const changes = {
    role: setRole(),
    name: byId('set-name').value.trim() || freeName(),
    type: byId<HTMLSelectElement>('set-type').value,
    protocol: byId<HTMLSelectElement>('set-protocol').value as Protocol,
    messageType: byId<HTMLSelectElement>('set-message-type').value as MessageType,
    mode: setMode(),
    host: byId('set-host').value.trim(),
    port: Number(byId('set-port').value)
  };
  const instrument = edited ?? { id: crypto.randomUUID(), message: '', exact: false, answer: 'normal' as const, orders: [], ...changes };
  const { problem, warning = '' } = await simulator.checkAddress({ ...instrument, ...changes });
  // A warning is shown one time. The second click on Save accepts it.
  const accepted = warning && byId('set-problem').textContent === warning;
  if (problem || (warning && !accepted)) {
    showProblem(problem || warning, !!problem);
    byId(!problem ? 'set-save' : problem.startsWith(changes.host) ? 'set-host' : 'set-port').focus();
    return;
  }
  const runs = stateOf(instrument.id) !== 'stopped';
  const moved = edited && (edited.role !== changes.role || edited.mode !== changes.mode || edited.host !== changes.host || edited.port !== changes.port);
  Object.assign(instrument, changes);
  if (!edited) instruments.push(instrument);
  settings.close();
  showDevices();
  select(instrument);
  if (!isHost(instrument) && !instrument.message) await createMessage();
  await saveInstruments();
  if (moved && runs) await simulator.start(instrument.id);
});
byId('remove').addEventListener('click', async () => {
  const removed = edited!;
  settings.close();
  if (await ask('Delete Connection', `Delete ${removed.name} and its message? Saved messages stay.`, 'Delete') === null) return;
  const position = instruments.indexOf(removed);
  instruments.splice(position, 1);
  [states, logs, lastSent, inboxes].forEach(map => map.delete(removed.id));
  selected = undefined;
  showDevices();
  select(instruments[Math.min(position, instruments.length - 1)]);
  await saveInstruments();
});
/** One analyzer and one host that talk to each other. */
byId('example').addEventListener('click', async () => {
  const common = { protocol: 'astm-checksum' as const, host: '127.0.0.1', port: await simulator.freePort(nextPort()), message: '', exact: false, answer: 'normal' as const, orders: [], messageType: 'OUL^R22 2.5.1' as const };
  const type = types.find(({ id }) => id === 'abbott-m2000')!;
  instruments.push(
    { id: crypto.randomUUID(), role: 'analyzer', name: type.name, type: type.id, mode: 'client', ...common },
    { id: crypto.randomUUID(), role: 'host', name: HOST_NAME, type: 'other', mode: 'server', ...common, orders: [{ sampleId: 'SIM-0001', tests: ['HIV0.6ml'] }] }
  );
  showDevices();
  select(instruments[0]);
  await createMessage();
  await saveInstruments();
  await simulator.start(instruments[1].id);
  await simulator.start(instruments[0].id);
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
    result: byId('result').value.trim(), time: time ? new Date(time).getTime() : Date.now(), messageType: selected!.messageType
  }));
}

const saved = byId<HTMLDialogElement>('messages');
function showMessages(): void {
  byId('no-messages').hidden = messages.length > 0;
  byId('message-list').replaceChildren(...messages.map(message => {
    const line = element('li');
    const use = element('button', '', message.name);
    use.type = 'button';
    use.addEventListener('click', () => {
      saved.close();
      setMessage(message.text, message.exact);
    });
    const remove = element('button');
    remove.type = 'button';
    remove.ariaLabel = `Delete ${message.name}`;
    remove.append(icon('trash'));
    remove.addEventListener('click', async () => {
      if (await ask('Delete Message', `Delete the saved message ${message.name}?`, 'Delete') === null) return;
      messages = messages.filter(other => other !== message);
      await simulator.saveMessages(messages);
      showMessages();
    });
    line.append(use, remove);
    return line;
  }));
}
byId('open').addEventListener('click', () => { showMessages(); saved.showModal(); });
byId('close-messages').addEventListener('click', () => saved.close());

const creating = byId<HTMLDialogElement>('creating');
function showKind(): void {
  const asks = chosen('kind') === 'request';
  byId('kind-help').hidden = !asks;
  byId('test-field').hidden = asks || typeOf(selected!.type).tests.length < 2;
  byId('result-field').hidden = byId('time-field').hidden = asks;
  // An empty field that is hidden must not stop the form
  byId<HTMLInputElement>('result').disabled = asks;
}
document.querySelectorAll('input[name=kind]').forEach(field => field.addEventListener('change', showKind));
byId('create').addEventListener('click', () => {
  // AckNak exchanges orders with ASTM only
  byId('kind-field').hidden = selected!.protocol === 'hl7';
  if (selected!.protocol === 'hl7') choose('kind', 'results');
  showKind();
  creating.showModal();
});
byId('create-cancel').addEventListener('click', () => creating.close());
byId('sample').addEventListener('submit', async () => {
  if (chosen('kind') === 'request') setMessage(await simulator.request(byId('sample-id').value.trim(), Number(byId('count').value)));
  else await createMessage();
});
byId<HTMLSelectElement>('test').addEventListener('change', showResults);
// The whole list of results opens again, not only the ones that match the field
byId('result').addEventListener('focus', event => (event.target as HTMLInputElement).select());
let checkTimer: number | undefined;
text.addEventListener('input', () => {
  screen.show();
  selected!.message = text.value;
  saveSoon();
  clearTimeout(checkTimer);
  checkTimer = setTimeout(() => void checkMessage(), 200);
});
screen.onPasteWithCodes(() => setMessage(text.value, true));
byId('exact').addEventListener('change', () => {
  selected!.exact = byId('exact').checked;
  saveSoon();
  showChecksum();
});
async function changeProtocol(protocol: Protocol): Promise<void> {
  selected!.protocol = protocol;
  showDevices();
  select(selected);
  // The main program reads the protocol from the saved settings
  await saveInstruments();
}
byId('checksum').addEventListener('change', () => void changeProtocol(byId('checksum').value as Protocol));
byId<HTMLSelectElement>('answer').addEventListener('change', () => {
  selected!.answer = byId<HTMLSelectElement>('answer').value as HowToAnswer;
  void saveInstruments();
});
byId<HTMLSelectElement>('received').addEventListener('change', () => showReceived(Number(byId<HTMLSelectElement>('received').value)));
byId('clean').addEventListener('click', async () => {
  if (!text.value.trim()) return;
  setMessage(await simulator.withoutPersonalData(text.value), false, 'Sample IDs are replaced, and names are removed. Read the text: comments can still contain a name.');
});
byId('open-file').addEventListener('click', async () => {
  const file = await simulator.openFile();
  if (!file) return;
  saved.close();
  if ('problem' in file) void checkMessage(file.problem);
  else setMessage(file.text, /<(STX|VT|ENQ)>/.test(file.text));
});
byId('save').addEventListener('click', async () => {
  if (!text.value.trim()) return;
  const kept = { text: text.value, exact: !isHost() && selected!.exact };
  const name = await ask('Save Message', 'The message stays on this computer only. A saved message with the same name is replaced.', 'Save', '');
  if (!name) return;
  messages = [...messages.filter(message => message.name !== name), { name, ...kept }]
    .sort((one, other) => one.name.localeCompare(other.name));
  await simulator.saveMessages(messages);
});

// ---- Test orders of a host ----

const ordering = byId<HTMLDialogElement>('ordering');
function showOrders(): void {
  const { id, orders } = selected!;
  byId('no-orders').hidden = orders.length > 0;
  byId<HTMLButtonElement>('send-orders').disabled = orders.length === 0 || stateOf(id) !== 'connected';
  byId('send-orders').title = stateOf(id) === 'connected' ? '' : 'Wait until an analyzer is connected';
  byId('order-list').replaceChildren(...orders.map(order => {
    const line = element('li');
    const edit = element('button');
    edit.type = 'button';
    edit.title = 'Change this order';
    edit.append(element('strong', '', order.sampleId), element('span', '', order.tests.join(', ')));
    edit.addEventListener('click', () => {
      byId('order-sample').value = order.sampleId;
      byId('order-tests').value = order.tests.join(', ');
      byId('order-tests').focus();
    });
    const remove = element('button');
    remove.type = 'button';
    remove.ariaLabel = `Delete the order for ${order.sampleId}`;
    remove.append(icon('trash'));
    remove.addEventListener('click', () => changeOrders(orders.filter(other => other !== order)));
    line.append(edit, remove);
    return line;
  }));
}
function changeOrders(orders: Order[]): void {
  selected!.orders = orders;
  void saveInstruments();
  showOrders();
}
byId('orders').addEventListener('click', () => { showOrders(); ordering.showModal(); });
byId('close-orders').addEventListener('click', () => ordering.close());
byId('order').addEventListener('submit', event => {
  event.preventDefault();
  const sampleId = byId('order-sample').value.trim();
  const tests = [...new Set(byId('order-tests').value.split(',').map(test => test.trim()).filter(Boolean))];
  const { orders } = selected!;
  const order = { sampleId, tests };
  // The same sample again changes its order
  changeOrders(orders.some(other => other.sampleId === sampleId) ? orders.map(other => other.sampleId === sampleId ? order : other) : [...orders, order]);
  byId('order-sample').value = '';
  byId('order-sample').focus();
});
byId('send-orders').addEventListener('click', () => {
  ordering.close();
  void simulator.sendOrders(selected!.id);
});

// ---- Buttons ----

addButton.addEventListener('click', () => openSettings(null));
byId('add-first').addEventListener('click', () => openSettings(null));
byId('start-all').addEventListener('click', () => instruments.filter(({ id }) => stateOf(id) === 'stopped').forEach(({ id }) => void simulator.start(id)));
byId('stop-all').addEventListener('click', () => instruments.forEach(({ id }) => void simulator.stop(id)));
byId('message-menu').addEventListener('click', () => byId('message-menu').hidePopover());
byId('send').addEventListener('click', () => void send(selected!, byId<HTMLSelectElement>('how').value as HowToSend));
byId('send-all').addEventListener('click', () => instruments
  .filter(instrument => !isHost(instrument) && stateOf(instrument.id) === 'connected' && !sending.has(instrument.id)).forEach(instrument => void send(instrument, 'normal')));
// ---- The sound of a new connection ----

let sound = localStorage.getItem('sound') !== 'off';
let audio: AudioContext | undefined;
let lastPing = -Infinity;
/** When AckNak is both ends of a connection, the first end made the sound already. */
function otherEndIsConnected(id: string): boolean {
  const port = instruments.find(instrument => instrument.id === id)?.port;
  return instruments.some(other => other.id !== id && other.port === port && stateOf(other.id) === 'connected');
}
/** A short, soft tone. Many connections at once make one sound. */
function ping(): void {
  if (!sound || performance.now() - lastPing < 400) return;
  lastPing = performance.now();
  audio ??= new AudioContext();
  void audio.resume();
  const now = audio.currentTime;
  const volume = new GainNode(audio, { gain: 0 });
  volume.gain.linearRampToValueAtTime(0.16, now + 0.008);
  volume.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
  const tone = new OscillatorNode(audio, { type: 'sine', frequency: 1175 });
  tone.connect(volume).connect(audio.destination);
  tone.start(now);
  tone.stop(now + 0.45);
}
function showSound(): void {
  const button = byId('sound');
  button.setAttribute('aria-pressed', String(sound));
  button.title = 'A short sound when a connection starts';
  button.replaceChildren(icon(sound ? 'speaker-high' : 'speaker-slash'), sound ? 'Sound On' : 'Sound Off');
}
byId('sound').addEventListener('click', () => {
  sound = !sound;
  localStorage.setItem('sound', sound ? 'on' : 'off');
  showSound();
  ping();
});
showSound();

byId('codes').addEventListener('click', () => {
  showsCodes = !showsCodes;
  localStorage.setItem('codes', showsCodes ? 'shown' : 'hidden');
  showCodes();
});
byId('copy').addEventListener('click', () => void copyLog(logs.get(selected!.id) ?? [], byId('copy')));
byId('clear').addEventListener('click', () => { logs.delete(selected!.id); entries.replaceChildren(); });

document.querySelectorAll<HTMLInputElement>('input[name=theme]').forEach(field => field.addEventListener('change', () => void simulator.setTheme(field.value as Theme)));

showCodes();
byId('sample-id').value = 'SIM-0001';
const start = await simulator.load();
({ instruments, messages, types } = start);
Object.entries(start.states).forEach(([id, state]) => states.set(id, state));
byId('version').textContent = `Version ${start.version}`;
addresses = start.addresses;
choose('theme', start.theme);
showDevices();
select(instruments[0]);
