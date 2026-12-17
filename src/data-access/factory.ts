import { LocalStorageSaveRepository, MemoryKV, type KV } from './LocalStorageSaveRepository';
import type { SaveRepository } from './SaveRepository';
import { desktopBridge, FileSaveRepository } from './FileSaveRepository';
import { StaticWorldRepository, type WorldRepository } from './WorldRepository';
import { loadBundledContent } from '../core/content/data';
import type { Content } from '../core/content/content';

/**
 * JEDYNE miejsce wyboru implementacji repozytoriów.
 * Przeglądarka: localStorage. Wersja Windows (Electron): pliki w %APPDATA%\PolskaFarma\saves.
 * Później: ApiSaveRepository (REST + baza danych).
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
  const desktop = desktopBridge();
  return {
    saves: desktop ? new FileSaveRepository(desktop) : new LocalStorageSaveRepository(kv),
    worlds: new StaticWorldRepository(import.meta.env.BASE_URL),
    content: loadBundledContent,
  };
}
