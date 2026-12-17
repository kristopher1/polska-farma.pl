import { compressToUTF16, decompressFromUTF16 } from 'lz-string';
import type { GameState } from '../core/state';
import { metaOf, type SaveMeta, type SaveRepository } from './SaveRepository';

const PREFIX = 'polskaFarma:save:';
const INDEX = 'polskaFarma:saves';
const PROTOTYPE_KEY = 'polskaFarmaSave_v1';

/** Minimalny interfejs Storage – pozwala testować z atrapą w Node. */
export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export class LocalStorageSaveRepository implements SaveRepository {
  constructor(private readonly kv: KV) {}

  private index(): SaveMeta[] {
    try {
      return JSON.parse(this.kv.getItem(INDEX) ?? '[]') as SaveMeta[];
    } catch {
      return [];
    }
  }

  async list(): Promise<SaveMeta[]> {
    const list = this.index().sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    // zapis z prototypu (ten sam origin) widoczny jako slot do importu
    if (this.kv.getItem(PROTOTYPE_KEY) && !list.some((m) => m.slot === 'prototyp')) {
      list.push({
        slot: 'prototyp',
        farmName: 'Zapis z prototypu',
        tick: 0,
        cash: 0,
        savedAt: '',
        schemaVersion: 0,
      });
    }
    return list;
  }

  async load(slot: string): Promise<unknown | null> {
    if (slot === 'prototyp') {
      const raw = this.kv.getItem(PROTOTYPE_KEY);
      return raw ? JSON.parse(raw) : null;
    }
    const raw = this.kv.getItem(PREFIX + slot);
    if (!raw) return null;
    const json = decompressFromUTF16(raw);
    if (!json) throw new Error('Zapis jest uszkodzony.');
    return JSON.parse(json);
  }

  async save(slot: string, state: GameState): Promise<void> {
    const data = compressToUTF16(JSON.stringify(state));
    try {
      this.kv.setItem(PREFIX + slot, data);
    } catch {
      throw new Error(
        'Brak miejsca w pamięci przeglądarki – usuń stare zapisy lub wyeksportuj grę do pliku.',
      );
    }
    const idx = this.index().filter((m) => m.slot !== slot);
    idx.push(metaOf(slot, state));
    this.kv.setItem(INDEX, JSON.stringify(idx));
  }

  async delete(slot: string): Promise<void> {
    this.kv.removeItem(PREFIX + slot);
    this.kv.setItem(INDEX, JSON.stringify(this.index().filter((m) => m.slot !== slot)));
  }
}

export class MemoryKV implements KV {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}
