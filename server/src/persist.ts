import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Arquivo JSON com escrita atômica (arquivo temporário + rename) e permissão 0600. */
export class JsonFile<T> {
  private readonly path: string;
  private readonly fallback: () => T;
  constructor(path: string, fallback: () => T) {
    this.path = path;
    this.fallback = fallback;
  }

  read(): T {
    try {
      if (!existsSync(this.path)) return this.fallback();
      return JSON.parse(readFileSync(this.path, 'utf8')) as T;
    } catch {
      return this.fallback();
    }
  }

  write(value: T): void {
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
    const tmp = `${this.path}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
    renameSync(tmp, this.path);
    try {
      chmodSync(this.path, 0o600);
    } catch {
      /* sistemas sem chmod */
    }
  }
}
