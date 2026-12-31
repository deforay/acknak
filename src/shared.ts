// Types only. The page and the main program both use them.
export type Protocol = 'hl7' | 'astm-checksum' | 'astm-nonchecksum';
export type ConnectionState = 'stopped' | 'waiting' | 'connected';
/** `client`: the simulator connects to the LIS. `server`: the LIS connects to the simulator. */
export interface Address { mode: 'client' | 'server'; host: string; port: number }
export type HowToSend = 'normal' | 'pieces' | 'twice' | 'stop' | 'checksum';
export interface LogEntry { at: number; kind: 'sent' | 'received' | 'info' | 'ok' | 'problem'; text: string }
export interface SendOutcome { ok: boolean; text: string }

/** One instrument as it is saved, with the message that is open for it. */
export interface InstrumentSettings extends Address {
  id: string;
  name: string;
  type: string;
  protocol: Protocol;
  message: string;
  exact: boolean;
}

export interface FieldInfo { id: string; name: string; value: string; meaning: string; place: number }
/** What the record and the field at the cursor are. */
export interface Explanation { record: string; recordName: string; field: number; part: string; fields: FieldInfo[] }

export interface SavedMessage { name: string; text: string; exact: boolean }

export interface RunSummary { id: string; name: string; savedAt: number; instrument: string }
/** A message that was sent, and the conversation with the LIS. */
export interface Run { name: string; savedAt: number; instrument: string; protocol: Protocol; message: string; exact: boolean; log: LogEntry[] }

export interface TypeInfo { id: string; name: string; protocols: Protocol[]; tests: { name: string; results: string[] }[] }

export interface StartData {
  instruments: InstrumentSettings[];
  messages: SavedMessage[];
  types: TypeInfo[];
  states: Record<string, ConnectionState>;
}

export type Update =
  | { id: string; state: ConnectionState }
  | { id: string; sending: boolean }
  | { id: string; log: LogEntry };

/** All that the page can ask from the main program. */
export interface SimulatorApi {
  load(): Promise<StartData>;
  saveInstruments(instruments: InstrumentSettings[]): Promise<void>;
  saveMessages(messages: SavedMessage[]): Promise<void>;
  start(id: string): Promise<void>;
  stop(id: string): Promise<void>;
  send(id: string, text: string, exact: boolean, how: HowToSend): Promise<SendOutcome>;
  sample(type: string, protocol: Protocol, request: { sampleId: string; count: number; test: string; result: string; time: number }): Promise<string>;
  check(text: string, protocol: Protocol): Promise<{ problems: string[]; framed: boolean }>;
  explain(text: string, place: number): Promise<Explanation | null>;
  readable(text: string): Promise<string>;
  withoutPersonalData(text: string): Promise<string>;
  openFile(): Promise<{ text: string } | { problem: string } | null>;
  copy(text: string): Promise<void>;
  runs(): Promise<RunSummary[]>;
  openRun(id: string): Promise<Run>;
  saveRun(run: Run): Promise<string>;
  removeRun(id: string): Promise<void>;
  showRunFolder(): Promise<void>;
  onUpdates(listener: (updates: Update[]) => void): void;
}
