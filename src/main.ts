import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, shell } from 'electron';
import { readFileSync, statSync } from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { SimulatedInstrument } from './core/instrument';
import { explain } from './core/fields';
import { problemsIn, withoutPersonalData } from './core/message';
import { INSTRUMENT_TYPES, sampleMessage } from './core/samples';
import { astmParts, exactParts, hl7Parts, isFramed, visible, withoutFrames } from './core/wire';
import type { HowToSend, InstrumentSettings, Protocol, Run, SavedMessage, StartData, Update } from './shared';
import { Runs } from './runs';
import { Store } from './store';

const LARGEST_FILE = 5 * 1024 * 1024;
const PAGE = path.join(__dirname, 'page', 'index.html');
const ICON = path.join(__dirname, 'page', 'icon.png');

let window: BrowserWindow | null = null;
let store: Store;
let runs: Runs;
const running = new Map<string, SimulatedInstrument>();

// The page gets news in groups, so that a long log does not slow it down
let updates: Update[] = [];
let sendUpdates: NodeJS.Timeout | null = null;
function tell(update: Update): void {
  updates.push(update);
  sendUpdates ??= setTimeout(() => {
    sendUpdates = null;
    window?.webContents.send('updates', updates);
    updates = [];
  }, 50);
}

function settingsOf(id: string): InstrumentSettings {
  const settings = store.saved.instruments.find(instrument => instrument.id === id);
  if (!settings) throw new Error('This instrument does not exist.');
  return settings;
}

function instrument(id: string): SimulatedInstrument {
  let found = running.get(id);
  if (!found) {
    found = new SimulatedInstrument();
    found.on('state', state => tell({ id, state }));
    found.on('sending', sending => tell({ id, sending }));
    found.on('log', log => tell({ id, log }));
    running.set(id, found);
  }
  return found;
}

function partsOf(settings: InstrumentSettings, text: string, exact: boolean) {
  if (exact) return exactParts(text, settings.protocol);
  const message = isFramed(text) ? withoutFrames(text) : text;
  if (settings.protocol === 'hl7') return hl7Parts(message);
  const frameSize = INSTRUMENT_TYPES.find(type => type.id === settings.type)?.frameSize;
  return astmParts(message, { withChecksum: settings.protocol === 'astm-checksum', frameSize });
}

function answerPage(): void {
  const answer = (action: string, work: (...values: any[]) => unknown) => ipcMain.handle(action, (_event, ...values) => work(...values));

  answer('load', (): StartData => ({
    ...store.saved,
    types: INSTRUMENT_TYPES.map(({ id, name, protocols, tests }) => ({ id, name, protocols, tests })),
    states: Object.fromEntries([...running].map(([id, { state }]) => [id, state]))
  }));
  answer('save-instruments', (instruments: InstrumentSettings[]) => {
    store.save({ instruments });
    for (const [id, simulated] of running) {
      if (instruments.some(kept => kept.id === id)) continue;
      simulated.stop();
      running.delete(id);
    }
  });
  answer('save-messages', (messages: SavedMessage[]) => store.save({ messages }));
  answer('start', (id: string) => {
    const { mode, host, port } = settingsOf(id);
    instrument(id).start({ mode, host, port });
  });
  answer('stop', (id: string) => instrument(id).stop());
  answer('send', (id: string, text: string, exact: boolean, how: HowToSend) => instrument(id).send(partsOf(settingsOf(id), text, exact), how));
  answer('sample', (type: string, protocol: Protocol, request) => sampleMessage(type, protocol, { ...request, time: new Date(request.time) }));
  answer('check', (text: string, protocol: Protocol) => ({ problems: problemsIn(text, protocol), framed: isFramed(text) }));
  answer('explain', (text: string, place: number) => explain(text, place));
  // Control characters do not show in a text field, so they get their names
  answer('readable', (text: string) => visible(Buffer.from(text)));
  answer('without-personal-data', (text: string) => withoutPersonalData(text));
  answer('copy', (text: string) => clipboard.writeText(text));
  answer('runs', () => runs.list());
  answer('open-run', (id: string) => runs.open(id));
  answer('save-run', (run: Run) => runs.save(run));
  answer('remove-run', (id: string) => runs.remove(id));
  answer('show-run-folder', async () => { await shell.openPath(runs.folder); });
  answer('open-file', async () => {
    const { filePaths: [file] } = await dialog.showOpenDialog(window!, { properties: ['openFile'] });
    if (!file) return null;
    if (statSync(file).size > LARGEST_FILE) return { problem: 'The file is larger than 5 MB.' };
    const bytes = readFileSync(file);
    const text = bytes.toString('utf8');
    const readable = text.includes('\uFFFD') ? bytes.toString('latin1') : text;
    return { text: /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(readable) ? visible(bytes) : readable.replace(/\r\n?/g, '\n') };
  });
}

function openWindow(): void {
  window = new BrowserWindow({
    width: 1320, height: 860, minWidth: 940, minHeight: 600, backgroundColor: '#f3f6f7', show: false, title: 'AckNak', icon: ICON,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => { if (url !== pathToFileURL(PAGE).href) event.preventDefault(); });
  window.on('closed', () => { window = null; });
  // A test must not take the keyboard from the person at this computer
  window.once('ready-to-show', () => process.env.ACKNAK_IN_BACKGROUND ? window?.showInactive() : window?.show());
  void window.loadFile(PAGE);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { window?.show(); window?.focus(); });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => running.forEach(simulated => simulated.stop()));
  void app.whenReady().then(() => {
    // An installed program on macOS has the icon already
    if (!app.isPackaged) app.dock?.setIcon(ICON);
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
    store = new Store(path.join(app.getPath('userData'), 'acknak.json'));
    runs = new Runs(path.join(app.getPath('userData'), 'runs'));
    answerPage();
    openWindow();
  });
}
