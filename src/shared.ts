// Types only. The page and the main program both use them.
export type Protocol = 'hl7' | 'astm-checksum' | 'astm-nonchecksum';
export type ConnectionState = 'stopped' | 'waiting' | 'connected';
/** `analyzer` sends results, as an instrument does. `host` receives and answers them, as a LIS does. */
export type Role = 'analyzer' | 'host';
/** `client`: AckNak connects to the other side. `server`: the other side connects to AckNak. */
export interface Address { mode: 'client' | 'server'; host: string; port: number }
export type HowToSend = 'normal' | 'pieces' | 'twice' | 'stop' | 'checksum' | 'number';
/** The kind of HL7 message for results, with its version. OUL^R22 came with version 2.5. */
export type MessageType = 'OUL^R22 2.5.1' | 'ORU^R01 2.5.1' | 'ORU^R01 2.4' | 'ORU^R01 2.3.1';
export type HowToAnswer = 'normal' | 'refuse-once' | 'refuse' | 'late' | 'silent' | 'close';
/** A problem stops the saving. A warning does not. */
export interface AddressCheck { problem?: string; warning?: string }
export type Theme = 'light' | 'dark' | 'system';
/** `step` says in plain words what was sent or received. `suggested` is the protocol that the other side seems to use. */
export interface LogEntry { at: number; kind: 'sent' | 'received' | 'info' | 'ok' | 'problem'; text: string; step?: string; suggested?: Protocol }
/** The tests that a host wants for one sample. */
export interface Order { sampleId: string; tests: string[] }
export interface SendOutcome { ok: boolean; text: string }

/** One connection as it is saved, with the message that is open for it. A host has no type and no message. */
export interface InstrumentSettings extends Address {
  id: string;
  role: Role;
  name: string;
  type: string;
  protocol: Protocol;
  messageType: MessageType;
  answer: HowToAnswer;
  message: string;
  exact: boolean;
  /** Of a host: what it answers when an analyzer asks for the tests of a sample */
  orders: Order[];
}

/** One part of a value, such as the code in `HIV^HIV load`. */
export interface FieldPart { label: string; value: string; meaning: string; place: number }
export interface FieldInfo { id: string; name: string; value: string; meaning: string; place: number; end: number; parts: FieldPart[] }
/** What the record and the field at the cursor are. */
export interface Explanation { record: string; recordName: string; field: number; part: string; fields: FieldInfo[]; end: number }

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
  theme: Theme;
  version: string;
  /** The addresses of this computer in its networks */
  addresses: string[];
}

export type Update =
  | { id: string; state: ConnectionState }
  | { id: string; sending: boolean }
  | { id: string; message: string }
  | { id: string; log: LogEntry };

/** All that the page can ask from the main program. */
export interface SimulatorApi {
  load(): Promise<StartData>;
  saveInstruments(instruments: InstrumentSettings[]): Promise<void>;
  saveMessages(messages: SavedMessage[]): Promise<void>;
  setTheme(theme: Theme): Promise<void>;
  /** Looks for settings that cannot work, before they are saved. */
  checkAddress(settings: InstrumentSettings): Promise<AddressCheck>;
  /** The first port from this one on that no program uses. */
  freePort(from: number): Promise<number>;
  start(id: string): Promise<void>;
  stop(id: string): Promise<void>;
  send(id: string, text: string, exact: boolean, how: HowToSend): Promise<SendOutcome>;
  sample(type: string, protocol: Protocol, request: { sampleId: string; count: number; test: string; result: string; time: number; messageType: MessageType }): Promise<string>;
  /** The message of an analyzer that asks for test orders. */
  request(protocol: Protocol, sampleId: string, count: number): Promise<string>;
  /** A host sends all its orders, although the analyzer did not ask. */
  sendOrders(id: string): Promise<SendOutcome>;
  check(text: string, protocol: Protocol): Promise<{ problems: string[]; framed: boolean }>;
  explain(text: string, place: number): Promise<Explanation | null>;
  explainAll(text: string): Promise<Explanation[]>;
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
