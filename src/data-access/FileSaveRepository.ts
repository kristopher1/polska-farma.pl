import type { GameState } from '../core/state';
import { metaOf, type SaveMeta, type SaveRepository } from './SaveRepository';

/** API udostępniane przez preload Electrona (electron/preload.ts). */
export interface DesktopBridge {
  saves: {
    list(): Promise<SaveMeta[]>;
    load(slot: string): Promise<unknown | null>;
    save(meta: SaveMeta, state: unknown): Promise<void>;
    delete(slot: string): Promise<void>;
  };
  info(): Promise<{ version: string; savesDir: string }>;
}

export function desktopBridge(): DesktopBridge | null {
  return (globalThis as { polskaFarmaDesktop?: DesktopBridge }).polskaFarmaDesktop ?? null;
}

/**
 * Zapisy w plikach JSON w %APPDATA%\PolskaFarma\saves (wersja Windows).
 * Odporne na czyszczenie danych przeglądarki; łatwe do skopiowania / kopii zapasowej.
 */
export class FileSaveRepository implements SaveRepository {
  constructor(private readonly bridge: DesktopBridge) {}
  list(): Promise<SaveMeta[]> {
    return this.bridge.saves.list();
  }
  load(slot: string): Promise<unknown | null> {
    return this.bridge.saves.load(slot);
  }
  save(slot: string, state: GameState): Promise<void> {
    return this.bridge.saves.save(metaOf(slot, state), state);
  }
  delete(slot: string): Promise<void> {
    return this.bridge.saves.delete(slot);
  }
}
