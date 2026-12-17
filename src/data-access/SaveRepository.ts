import type { GameState } from '../core/state';

export interface SaveMeta {
  slot: string;
  farmName: string;
  tick: number;
  cash: number;
  savedAt: string; // czas rzeczywisty zapisu (ISO)
  schemaVersion: number;
}

/** Zapis gry za interfejsem asynchronicznym: localStorage dziś, plik (Electron) i REST jutro. */
export interface SaveRepository {
  list(): Promise<SaveMeta[]>;
  load(slot: string): Promise<unknown | null>; // surowy obiekt – migracje robi warstwa wyżej
  save(slot: string, state: GameState): Promise<void>;
  delete(slot: string): Promise<void>;
}

export function metaOf(slot: string, s: GameState): SaveMeta {
  return {
    slot,
    farmName: s.meta.farmName,
    tick: s.clock.tick,
    cash: s.cash,
    savedAt: new Date().toISOString(),
    schemaVersion: s.schemaVersion,
  };
}
