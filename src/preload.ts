import { contextBridge, ipcRenderer } from 'electron';
import type { SimulatorApi } from './shared';

const ask = (action: string) => (...values: unknown[]) => ipcRenderer.invoke(action, ...values);

const api: SimulatorApi = {
  load: ask('load'),
  saveInstruments: ask('save-instruments'),
  saveMessages: ask('save-messages'),
  setTheme: ask('set-theme'),
  checkAddress: ask('check-address'),
  freePort: ask('free-port'),
  start: ask('start'),
  stop: ask('stop'),
  send: ask('send'),
  sample: ask('sample'),
  request: ask('request'),
  sendOrders: ask('send-orders'),
  check: ask('check'),
  explain: ask('explain'),
  explainAll: ask('explain-all'),
  readable: ask('readable'),
  withoutPersonalData: ask('without-personal-data'),
  openFile: ask('open-file'),
  copy: ask('copy'),
  runs: ask('runs'),
  openRun: ask('open-run'),
  saveRun: ask('save-run'),
  removeRun: ask('remove-run'),
  showRunFolder: ask('show-run-folder'),
  onUpdates: listener => { ipcRenderer.on('updates', (_event, updates) => listener(updates)); }
};
contextBridge.exposeInMainWorld('simulator', api);
