import type { Content } from '../content/content';
import { newGame } from '../newGame';
import type { GameState } from '../state';
import { dateToTick } from '../time';
import type { WorldIndex } from '../world';

/** Zapis z prototypu PolskaFarma.html (v2.1): ma `money`, nie ma `schemaVersion`. */
export function isPrototypeSave(s: Record<string, unknown>): boolean {
  return s.schemaVersion === undefined && typeof s.money === 'number';
}

/** Nazwy maszyn z prototypu → id katalogu (prototyp identyfikował maszyny po nazwie i indeksie). */
const MACHINE_BY_NAME: Record<string, string> = {
  'Ursus C-330': 'ursus-c330',
  'Władymirec T-25': 'vladimirec-t25',
  'Ursus C-360': 'ursus-c360',
  'Ursus 3512': 'ursus-3512',
  'Ursus 912': 'ursus-912',
  'Zetor 7211': 'zetor-7211',
  'MTZ Belarus 820': 'mtz-82',
  'Pług 2-skibowy': 'plough-2',
  'Brona polowa 2,8 m': 'harrow-28',
  'Siewnik 2,5 m': 'seeder-25',
  'Rozsiewacz nawozów': 'spreader-600',
  'Opryskiwacz 600 l': 'sprayer-600',
  'Przyczepa 4 t': 'trailer-4t',
  'Bizon Super Z056': 'bizon-z056',
  'Bizon BS Z110': 'bizon-z110',
  'Agregat Rolmaco Compact': 'cultivator-25',
};

/** Towary prototypu (niespójne klucze: grain/wheat, rape/canola) → towary v1. */
const COMMODITY_MAP: Record<string, string> = {
  grain: 'wheat',
  wheat: 'wheat',
  barley: 'barley',
  rye: 'rye',
  canola: 'rapeseed',
  rape: 'rapeseed',
  corn: 'corn',
  beets: 'sugar-beet',
  potatoes: 'potato',
  grass: 'hay',
};
const SEED_MAP: Record<string, string> = {
  wheat: 'seed-wheat',
  barley: 'seed-barley',
  rape: 'seed-rapeseed',
  corn: 'seed-corn',
};

/**
 * Prototyp miał pola-prostokąty niezwiązane z mapą, więc pól nie przenosimy: gracz dostaje działki
 * startowe Dworzysk. Przenosimy: nazwę, tryb, gotówkę, datę, posiadane maszyny (stan techniczny),
 * zapasy płodów i materiałów, motyw.
 */
export function migratePrototype(p: Record<string, unknown>, content: Content, world: WorldIndex): GameState {
  const owned = (Array.isArray(p.machines) ? p.machines : []) as {
    name?: string;
    owned?: boolean;
    condition?: number;
    kind?: string;
  }[];
  const tractor = owned.find(
    (m) =>
      m.owned &&
      m.kind === 'Ciągnik' &&
      m.name &&
      MACHINE_BY_NAME[m.name] &&
      content.starter.tractorChoices.includes(MACHINE_BY_NAME[m.name]!),
  );
  const state = newGame(content, world, {
    farmName: typeof p.farmName === 'string' && p.farmName.trim().length >= 2 ? p.farmName : 'Gospodarstwo',
    mode: p.gameMode === 'god' ? 'god' : 'normal',
    tractorId: tractor?.name ? MACHINE_BY_NAME[tractor.name]! : content.starter.tractorChoices[0]!,
    seed: Math.floor(Number(p.money) * 7 + Number(p.day ?? 1) * 13) >>> 0,
  });
  // data: prototyp miał 30-dniowe miesiące i month 0-based
  const year = Math.max(1, Number(p.year) || 1);
  const month = Math.min(12, Math.max(1, (Number(p.month) || 0) + 1));
  const day = Math.min(28, Math.max(1, Number(p.day) || 1));
  state.clock.tick = dateToTick(year, month, day, 6);
  state.meta.startTick = state.clock.tick;
  state.cash = Math.round(Number(p.money) || 0);
  state.ledger = [
    { tick: state.clock.tick, amount: state.cash, category: 'start', note: 'Import zapisu z prototypu' },
  ];
  // maszyny: zastąp zestaw startowy posiadanymi w prototypie (bez duplikatów po nazwie)
  const imported = owned.filter((m) => m.owned && m.name && MACHINE_BY_NAME[m.name]);
  if (imported.length) {
    state.machines = {};
    const seen = new Set<string>();
    for (const m of imported) {
      if (seen.has(m.name!)) continue;
      seen.add(m.name!);
      const id = `m${state.nextId++}`;
      state.machines[id] = {
        id,
        defId: MACHINE_BY_NAME[m.name!]!,
        condition: Math.max(0, Math.min(100, m.condition ?? 90)),
        hours: 0,
        busyJobId: null,
        boughtTick: state.clock.tick,
      };
    }
  }
  const inv: Record<string, number> = {};
  for (const [k, c] of Object.entries(COMMODITY_MAP)) {
    const v = Number(p[k]);
    if (v > 0) inv[c] = Math.round(((inv[c] ?? 0) + v) * 100) / 100;
  }
  const seeds = (p.seeds ?? {}) as Record<string, number>;
  for (const [k, c] of Object.entries(SEED_MAP)) if (Number(seeds[k]) > 0) inv[c] = Number(seeds[k]);
  if (Number(p.fertilizer) > 0) inv['fertilizer'] = Math.round(Number(p.fertilizer) * 1000); // prototyp: tony
  if (Number(p.spray) > 0) inv['spray'] = Math.round(Number(p.spray) * 1000); // prototyp: „tony równoważne” = litry/1000
  state.inventory = inv;
  if (['yellow', 'green', 'red', 'blue'].includes(String(p.theme)))
    state.settings.theme = p.theme as GameState['settings']['theme'];
  state.log.unshift({
    tick: state.clock.tick,
    kind: 'info',
    text: 'Zaimportowano zapis z prototypu (pola przeniesiono na działki Dworzysk).',
  });
  return state;
}
