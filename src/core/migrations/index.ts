import type { Content } from '../content/content';
import type { GameState } from '../state';
import { SCHEMA_VERSION } from '../state';
import type { WorldIndex } from '../world';
import { migratePrototype, isPrototypeSave } from './v0_prototype_to_v1';
import { v1_to_v2 } from './v1_to_v2';
import { v2_to_v3 } from './v2_to_v3';
import { v3_to_v4 } from './v3_to_v4';
import { v4_to_v5 } from './v4_to_v5';
import { v5_to_v6 } from './v5_to_v6';
import { v6_to_v7 } from './v6_to_v7';
import { v7_to_v8 } from './v7_to_v8';
import { v8_to_v9 } from './v8_to_v9';
import { v9_to_v10 } from './v9_to_v10';

/**
 * Łańcuch migracji: zapis z dowolnej wersji → bieżąca SCHEMA_VERSION.
 * Kolejne kroki dopisujemy jako pliki vN_to_vN+1.ts i rejestrujemy w STEPS.
 */
type Step = (s: Record<string, unknown>) => Record<string, unknown>;
const STEPS: Record<number, Step> = {
  1: v1_to_v2,
  2: v2_to_v3,
  3: v3_to_v4,
  4: v4_to_v5,
  5: v5_to_v6,
  6: v6_to_v7,
  7: v7_to_v8,
  8: v8_to_v9,
  9: v9_to_v10,
};

export function migrate(raw: unknown, content: Content, world: WorldIndex): GameState {
  if (!raw || typeof raw !== 'object') throw new Error('Nieprawidłowy plik zapisu.');
  let s = raw as Record<string, unknown>;
  if (isPrototypeSave(s)) return migratePrototype(s, content, world);
  let v = Number(s.schemaVersion);
  if (!Number.isInteger(v) || v < 1) throw new Error('Nieznana wersja zapisu.');
  if (v > SCHEMA_VERSION) throw new Error('Zapis pochodzi z nowszej wersji gry.');
  while (v < SCHEMA_VERSION) {
    const step = STEPS[v];
    if (!step) throw new Error(`Brak migracji z wersji ${v}.`);
    s = step(s);
    v++;
    s.schemaVersion = v;
  }
  return s as unknown as GameState;
}
