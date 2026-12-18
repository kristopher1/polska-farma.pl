import { signal } from '@preact/signals';
import type { Simulation } from '../core';
import type { Operation } from '../core/content/schema';
import type { Repositories } from '../data-access/factory';
import type { MapRenderer } from '../render/MapRenderer';
import type { MapLayer } from '../render/colors';
import type { World } from '../core/world';
import type { Content } from '../core/content/content';

export type Phase = 'loading' | 'menu' | 'newgame' | 'playing' | 'error';
export type PanelId =
  | 'farm'
  | 'build'
  | 'animals'
  | 'workers'
  | 'bank'
  | 'village'
  | 'skills'
  | 'machines'
  | 'storage'
  | 'market'
  | 'shop'
  | 'dealer'
  | 'jobs'
  | 'finance'
  | 'log'
  | 'fields'
  | 'help'
  | 'settings';

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'good' | 'bad';
}
export interface Floater {
  id: number;
  text: string;
  good: boolean;
}

/** Stan interfejsu (nie gry). Stan gry czytamy z sim.state; `version` wymusza odświeżenie widoków. */
export const ui = {
  phase: signal<Phase>('loading'),
  error: signal<string>(''),
  version: signal(0),
  selected: signal<string | null>(null),
  hovered: signal<string | null>(null),
  panel: signal<PanelId | null>(null),
  /** Wysyłka zestawu: jedna działka albo kilka po kolei (kolejka). */
  dispatch: signal<{ parcelId: string; op: Operation; batch?: string[] } | null>(null),
  /** Zaznaczenie wielu działek (Shift + klik). */
  multi: signal<string[]>([]),
  /** Menu kontekstowe (PPM) nad działką. */
  context: signal<{ parcelId: string; x: number; y: number } | null>(null),
  /** Ustawienia grafiki (preferencje przeglądarki, nie stan gry). */
  gfx: signal(loadGfx()),
  toasts: signal<Toast[]>([]),
  floaters: signal<Floater[]>([]),
  layer: signal<MapLayer>('crops'),
  menuOpen: signal(false),
  /** Tryb budowy: wybrany budynek i obrót (null = zwykła mapa). */
  build: signal<{ defId: string; rot: 0 | 1 } | null>(null),
  /** Budynek wskazany na mapie (podświetlenie w panelu budowy). */
  building: signal<string | null>(null),
};

export interface Game {
  sim: Simulation;
  renderer: MapRenderer | null;
  slot: string;
}

export const env: {
  repos: Repositories | null;
  world: World | null;
  content: Content | null;
  game: Game | null;
} = {
  repos: null,
  world: null,
  content: null,
  game: null,
};

let seq = 1;
export function toast(text: string, kind: Toast['kind'] = 'info'): void {
  const t = { id: seq++, text, kind };
  ui.toasts.value = [...ui.toasts.value.slice(-4), t];
  setTimeout(
    () => (ui.toasts.value = ui.toasts.value.filter((x) => x.id !== t.id)),
    kind === 'bad' ? 5000 : 3200,
  );
}
export function floater(text: string, good: boolean): void {
  const f = { id: seq++, text, good };
  ui.floaters.value = [...ui.floaters.value, f];
  setTimeout(() => (ui.floaters.value = ui.floaters.value.filter((x) => x.id !== f.id)), 1600);
}

let lastSoft = 0;
let softTimer: number | null = null;
/**
 * Odświeżenie UI od upływu czasu gry: najwyżej co 250 ms. Przy ×100 ticki lecą co klatkę, a pełne
 * przerysowanie paneli 60 razy na sekundę zjadało czas potrzebny mapie. Akcje gracza używają bump().
 */
export function bumpSoft(): void {
  const now = performance.now();
  if (now - lastSoft >= 250) {
    lastSoft = now;
    bump();
  } else if (softTimer === null) {
    softTimer = window.setTimeout(
      () => {
        softTimer = null;
        lastSoft = performance.now();
        bump();
      },
      250 - (now - lastSoft),
    );
  }
}

let pending = false;
/** Odświeżenie UI najwyżej raz na klatkę. */
export function bump(): void {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    ui.version.value++;
  });
}

/** Subskrypcja odświeżeń stanu gry w komponencie (odczyt sygnału wersji). */
export function useGameVersion(): number {
  return ui.version.value;
}

export interface GfxPrefs {
  particles: boolean;
  textures: boolean;
  /** Mapa w pełnej gęstości ekranu HiDPI (do 2×); wyłączone = 1×, znacznie mniej pikseli do narysowania. */
  hiRes: boolean;
}
const GFX_KEY = 'polskaFarma:gfx';
function loadGfx(): GfxPrefs {
  try {
    return {
      particles: true,
      textures: true,
      hiRes: true,
      ...(JSON.parse(localStorage.getItem(GFX_KEY) ?? '{}') as Partial<GfxPrefs>),
    };
  } catch {
    return { particles: true, textures: true, hiRes: true };
  }
}
export function setGfx(p: Partial<GfxPrefs>): void {
  ui.gfx.value = { ...ui.gfx.value, ...p };
  localStorage.setItem(GFX_KEY, JSON.stringify(ui.gfx.value));
  env.game?.renderer?.setGfx(ui.gfx.value);
}
