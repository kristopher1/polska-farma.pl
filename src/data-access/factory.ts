import { LocalStorageSaveRepository, MemoryKV, type KV } from './LocalStorageSaveRepository';
import type { SaveRepository } from './SaveRepository';
import { StaticWorldRepository, type WorldRepository } from './WorldRepository';
import { loadBundledContent } from '../core/content/data';
import type { Content } from '../core/content/content';

/**
 * JEDYNE miejsce wyboru implementacji repozytoriów.
 * Później: FileSaveRepository (Electron, %APPDATA%/PolskaFarma), ApiSaveRepository (REST).
 */
export interface Repositories {
  saves: SaveRepository;
  worlds: WorldRepository;
  content: () => Content;
}

export function createRepositories(): Repositories {
  let kv: KV;
  try {
    const t = '__pf_test__';
    localStorage.setItem(t, t);
    localStorage.removeItem(t);
    kv = localStorage;
  } catch {
    kv = new MemoryKV(); // np. sandbox bez localStorage – gra działa, zapis tylko eksportem do pliku
  }
  return {
    saves: new LocalStorageSaveRepository(kv),
    worlds: new StaticWorldRepository(import.meta.env.BASE_URL),
    content: loadBundledContent,
  };
}
