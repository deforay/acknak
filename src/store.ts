import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { InstrumentSettings, SavedMessage } from './shared';

export interface Saved { instruments: InstrumentSettings[]; messages: SavedMessage[] }

/** Keeps the instruments and messages in one file on this computer. */
export class Store {
  readonly saved: Saved = { instruments: [], messages: [] };

  constructor(private readonly file: string) {
    if (!existsSync(file)) return;
    try {
      const { instruments, messages } = JSON.parse(readFileSync(file, 'utf8'));
      if (Array.isArray(instruments)) this.saved.instruments = instruments;
      if (Array.isArray(messages)) this.saved.messages = messages;
    } catch {
      // Kept beside the new file, so that a person can still repair it
      renameSync(file, `${file}.damaged`);
    }
  }

  save(changes: Partial<Saved>): void {
    Object.assign(this.saved, changes);
    // A stop while writing leaves the old file complete
    writeFileSync(`${this.file}.new`, JSON.stringify(this.saved, null, 2), { mode: 0o600 });
    renameSync(`${this.file}.new`, this.file);
  }
}
