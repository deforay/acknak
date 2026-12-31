import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import type { Run, RunSummary } from './shared';

/** Keeps each saved run in its own file, so that a person can copy one or send it to somebody. */
export class Runs {
  constructor(readonly folder: string) {
    mkdirSync(folder, { recursive: true });
  }

  private file(id: string): string {
    if (!/^[\w-]+$/.test(id)) throw new Error('This run does not exist.');
    return path.join(this.folder, `${id}.json`);
  }

  save(run: Run): string {
    const id = `${new Date(run.savedAt).toISOString().slice(0, 19).replace(/[:T]/g, '-')}-${Math.random().toString(36).slice(2, 8)}`;
    const file = this.file(id);
    writeFileSync(`${file}.new`, JSON.stringify(run, null, 2), { mode: 0o600 });
    renameSync(`${file}.new`, file);
    return id;
  }

  open(id: string): Run {
    const run = JSON.parse(readFileSync(this.file(id), 'utf8'));
    if (typeof run?.name !== 'string' || typeof run.message !== 'string' || !Array.isArray(run.log)) throw new Error('This file is not a run.');
    return run;
  }

  /** The newest first. A file that is not a run is left out. */
  list(): RunSummary[] {
    return readdirSync(this.folder).filter(file => file.endsWith('.json')).flatMap(file => {
      const id = file.slice(0, -5);
      try {
        const { name, savedAt, instrument } = this.open(id);
        return [{ id, name, savedAt, instrument }];
      } catch {
        return [];
      }
    }).sort((one, other) => other.savedAt - one.savedAt);
  }

  remove(id: string): void {
    rmSync(this.file(id), { force: true });
  }
}
