import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { InstrumentSettings, SavedMessage, Theme } from './shared';

export interface Saved { instruments: InstrumentSettings[]; messages: SavedMessage[]; theme: Theme }

/** Keeps the instruments and messages in one file on this computer. */
export class Store {
  readonly saved: Saved = { instruments: [], messages: [], theme: 'light' };

  constructor(private readonly file: string) {
    if (!existsSync(file)) return;
    try {
      const { instruments, messages, theme } = JSON.parse(readFileSync(file, 'utf8'));
      if (Array.isArray(instruments)) {
        // Version 0.1 had analyzers only, and version 0.4 had no orders or message types
        this.saved.instruments = instruments.map(saved => ({ ...saved, role: saved.role ?? 'analyzer', answer: saved.answer ?? 'normal', orders: saved.orders ?? [], messageType: saved.messageType ?? 'OUL^R22 2.5.1' }));
      }
      if (Array.isArray(messages)) this.saved.messages = messages;
      if (['light', 'dark', 'system'].includes(theme)) this.saved.theme = theme;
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
