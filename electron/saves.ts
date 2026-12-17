import { promises as fs } from 'node:fs';
import path from 'node:path';

/**
 * Zapisy gry jako pliki JSON w %APPDATA%\PolskaFarma\saves (Windows).
 * Zapis atomowy: plik tymczasowy → rename; poprzednia wersja zostaje jako .bak.
 * Nazwa slotu jest filtrowana (bez ścieżek), żeby renderer nie mógł pisać poza katalog zapisów.
 */
export interface SaveMetaFile {
  slot: string;
  farmName: string;
  tick: number;
  cash: number;
  savedAt: string;
  schemaVersion: number;
}

export class FileSaves {
  constructor(private readonly dir: string) {}

  private file(slot: string): string {
    const safe = slot.replace(/[^a-zA-Z0-9_\-ąćęłńóśźżĄĆĘŁŃÓŚŹŻ ]/g, '_').slice(0, 60) || 'slot';
    return path.join(this.dir, `${safe}.json`);
  }

  async list(): Promise<SaveMetaFile[]> {
    await fs.mkdir(this.dir, { recursive: true });
    const out: SaveMetaFile[] = [];
    for (const f of await fs.readdir(this.dir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const raw = JSON.parse(await fs.readFile(path.join(this.dir, f), 'utf8')) as { meta?: SaveMetaFile };
        if (raw.meta) out.push(raw.meta);
      } catch {
        /* uszkodzony plik pomijamy – zostaje .bak */
      }
    }
    return out.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }

  async load(slot: string): Promise<unknown | null> {
    try {
      const raw = JSON.parse(await fs.readFile(this.file(slot), 'utf8')) as { state?: unknown };
      return raw.state ?? null;
    } catch {
      try {
        const bak = JSON.parse(await fs.readFile(this.file(slot) + '.bak', 'utf8')) as { state?: unknown };
        return bak.state ?? null;
      } catch {
        return null;
      }
    }
  }

  async save(meta: SaveMetaFile, state: unknown): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    const target = this.file(meta.slot);
    const tmp = `${target}.tmp`;
    await fs.writeFile(tmp, JSON.stringify({ meta, state }), 'utf8');
    try {
      await fs.copyFile(target, `${target}.bak`);
    } catch {
      /* pierwszy zapis – brak poprzedniej wersji */
    }
    await fs.rename(tmp, target);
  }

  async delete(slot: string): Promise<void> {
    await fs.rm(this.file(slot), { force: true });
    await fs.rm(this.file(slot) + '.bak', { force: true });
  }
}
