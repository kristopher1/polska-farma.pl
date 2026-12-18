import type { BuildingDef, StorageKind } from '../content/schema';
import type { Ctx, Result } from '../ctx';
import { addCash, addInventory, fail, fmtAmount, fmtMoney, log, newId, ok } from '../ctx';
import type { BuildingInstance, Job } from '../state';
import { hoursToTicks } from '../time';
import { machineValue } from './economy';
import { sellPrice } from './market';
import { animalsBlockDemolish } from './animals';

/**
 * Siedlisko: budynki na siatce placu, pojemności magazynów, miejsca pod dachem dla maszyn,
 * budowa jako zadanie w kolejce, utrzymanie budynków.
 */

export const STORAGE_NAMES: Record<StorageKind, string> = {
  grain: 'Zboża i rzepak',
  roots: 'Ziemniaki i buraki',
  hay: 'Siano i sianokiszonka',
  fuel: 'Olej napędowy',
  manure: 'Obornik',
};

/** Wymiary budynku w komórkach po obrocie. */
export function footprint(def: BuildingDef, rot: 0 | 1): { w: number; h: number } {
  return rot ? { w: def.h, h: def.w } : { w: def.w, h: def.h };
}

function occupied(ctx: Ctx, ignoreId?: string): Set<number> {
  const y = ctx.world.world.farmyard;
  const out = new Set<number>();
  if (!y) return out;
  for (const b of ctx.state.buildings ?? []) {
    if (b.id === ignoreId) continue;
    const { w, h } = footprint(ctx.content.building(b.defId), b.rot);
    for (let r = b.r; r < b.r + h; r++) for (let c = b.c; c < b.c + w; c++) out.add(r * y.cols + c);
  }
  return out;
}

/** Czy budynek można postawić w tym miejscu (null = można). */
export function placementBlocker(ctx: Ctx, defId: string, c: number, r: number, rot: 0 | 1): string | null {
  const y = ctx.world.world.farmyard;
  if (!y) return 'To gospodarstwo nie ma placu pod budowę.';
  const def = ctx.content.building(defId);
  if (def.fixed) return 'Tego budynku nie można postawić.';
  const { w, h } = footprint(def, rot);
  if (c < 0 || r < 0 || c + w > y.cols || r + h > y.rows) return 'Budynek wychodzi poza plac siedliska.';
  const occ = occupied(ctx);
  for (let rr = r; rr < r + h; rr++)
    for (let cc = c; cc < c + w; cc++) {
      const i = rr * y.cols + cc;
      if (!y.buildable[i]) return 'Budynek wychodzi poza granicę działki.';
      if (occ.has(i)) return 'To miejsce zajmuje inny budynek.';
    }
  return null;
}

/** Pierwsze wolne miejsce na budynek (od budynku gospodarstwa w głąb placu i w stronę drogi). */
export function findFreeSpot(ctx: Ctx, defId: string, rot: 0 | 1 = 0): { c: number; r: number } | null {
  const y = ctx.world.world.farmyard;
  if (!y) return null;
  const f = y.startFootprint;
  const order: number[] = [];
  for (let d = 0; d < y.cols; d++) {
    const a = f.c + f.w + d,
      b = f.c - 1 - d;
    if (a < y.cols) order.push(a);
    if (b >= 0) order.push(b);
  }
  for (const c of order)
    for (let r = 0; r < y.rows; r++) if (!placementBlocker(ctx, defId, c, r, rot)) return { c, r };
  return null;
}

const ready = (ctx: Ctx) => (ctx.state.buildings ?? []).filter((b) => b.status === 'ready');

/** Pojemność magazynu danego rodzaju (t albo l) z gotowych budynków. */
export function capacity(ctx: Ctx, kind: StorageKind): number {
  return ready(ctx).reduce((a, b) => a + (ctx.content.building(b.defId).provides[kind] ?? 0), 0);
}

/** Zajętość magazynu danego rodzaju. */
export function stored(ctx: Ctx, kind: StorageKind): number {
  if (kind === 'fuel') return ctx.state.inventory.diesel ?? 0;
  let sum = 0;
  for (const [k, v] of Object.entries(ctx.state.inventory))
    if (ctx.content.commodity(k).storage === kind) sum += v;
  return Math.round(sum * 1000) / 1000;
}

export function freeCapacity(ctx: Ctx, kind: StorageKind): number {
  return capacity(ctx, kind) - stored(ctx, kind);
}

export function machineSlots(ctx: Ctx): number {
  return ready(ctx).reduce((a, b) => a + (ctx.content.building(b.defId).provides.machineSlots ?? 0), 0);
}

/** Maszyny pod dachem: najcenniejsze zajmują miejsca w garażach i wiatach. */
export function machinesUnderRoof(ctx: Ctx): Set<string> {
  const slots = machineSlots(ctx);
  const ids = Object.keys(ctx.state.machines).sort(
    (a, b) => machineValue(ctx, b) - machineValue(ctx, a) || a.localeCompare(b),
  );
  return new Set(ids.slice(0, slots));
}

/**
 * Zbiór do magazynu z limitem pojemności. Nadwyżka jedzie od razu do skupu (taniej).
 * Towary bez rodzaju magazynu (materiały) – bez limitu.
 */
export function storeProduce(
  ctx: Ctx,
  commodity: string,
  amount: number,
): { stored: number; sold: number; value: number } {
  const cd = ctx.content.commodity(commodity);
  if (!cd.storage) {
    addInventory(ctx, commodity, amount);
    return { stored: amount, sold: 0, value: 0 };
  }
  const free = Math.max(0, freeCapacity(ctx, cd.storage));
  const keep = Math.round(Math.min(free, amount) * 1000) / 1000;
  const sold = Math.round((amount - keep) * 1000) / 1000;
  if (keep > 0) addInventory(ctx, commodity, keep);
  let value = 0;
  if (sold > 0) {
    value = Math.round(sold * sellPrice(ctx, commodity) * ctx.content.balance.buildings.overflowSellFactor);
    addCash(ctx, value, 'sale', `Brak miejsca w magazynie – ${cd.name} ${fmtAmount(sold, cd.unit)} do skupu`);
    log(
      ctx,
      `Magazyn pełny (${STORAGE_NAMES[cd.storage].toLowerCase()}): ${fmtAmount(sold, cd.unit)} ` +
        `${cd.name.toLowerCase()} pojechało prosto do skupu za ${fmtMoney(value)}. Postaw większy magazyn.`,
      'bad',
    );
  }
  return { stored: keep, sold, value };
}

/** Budynki startowe: dom z budynkiem gospodarczym (z mapy) i mały zbiornik ON. */
export function ensureFarmyard(ctx: Ctx): void {
  const s = ctx.state;
  s.buildings ??= [];
  if (s.buildings.some((b) => b.defId === 'start-house')) return;
  const f = ctx.world.world.farmyard?.startFootprint ?? { c: 0, r: 0, w: 0, h: 0 };
  const now = s.clock.tick;
  const add = (defId: string, c: number, r: number, rot: 0 | 1 = 0) =>
    s.buildings.push({
      id: newId(ctx, 'b'),
      defId,
      c,
      r,
      rot,
      status: 'ready',
      jobId: null,
      placedTick: now,
      paid: 0,
    });
  add('start-house', f.c, f.r);
  const spot = findFreeSpot(ctx, 'fuel-tank');
  add('fuel-tank', spot?.c ?? 0, spot?.r ?? 0);
}

function constructionPhases(now: number, days: number) {
  const end = now + Math.max(1, hoursToTicks(days * 24));
  return { end, phases: [{ type: 'wait' as const, start: now, end }] };
}

export function placeBuilding(ctx: Ctx, defId: string, c: number, r: number, rot: 0 | 1): Result {
  const block = placementBlocker(ctx, defId, c, r, rot);
  if (block) return fail(block);
  const def = ctx.content.building(defId);
  const s = ctx.state;
  if (s.cash < def.price) return fail(`Za mało pieniędzy: budowa kosztuje ${fmtMoney(def.price)}.`);
  addCash(ctx, -def.price, 'building', `Budowa: ${def.name}`);
  const now = s.clock.tick;
  const b: BuildingInstance = {
    id: newId(ctx, 'b'),
    defId,
    c,
    r,
    rot,
    status: 'building',
    jobId: null,
    placedTick: now,
    paid: def.price,
  };
  const jobId = newId(ctx, 'c');
  const { end, phases } = constructionPhases(now, def.buildDays);
  b.jobId = jobId;
  s.buildings.push(b);
  s.jobs.push({
    id: jobId,
    createdTick: now,
    start: now,
    end,
    phases,
    data: { kind: 'construction', buildingId: b.id, label: def.name },
  });
  ctx.events.push({ type: 'JobStarted', jobId });
  ctx.events.push({ type: 'BuildingPlaced', buildingId: b.id });
  log(ctx, `Rozpoczęto budowę: ${def.name} (${fmtMoney(def.price)}, ok. ${def.buildDays} dni).`);
  return ok();
}

/** Koniec budowy (wywoływane z kolejki zadań). */
export function completeConstruction(ctx: Ctx, job: Job): void {
  if (job.data.kind !== 'construction') return;
  const id = job.data.buildingId;
  const b = ctx.state.buildings.find((x) => x.id === id);
  if (!b) return;
  b.status = 'ready';
  b.jobId = null;
  ctx.events.push({ type: 'BuildingCompleted', buildingId: b.id });
  log(ctx, `Zakończono budowę: ${ctx.content.building(b.defId).name}.`, 'good');
}

/** Rozbiórka gotowego budynku albo anulowanie budowy (częściowy zwrot). */
export function demolishBuilding(ctx: Ctx, id: string): Result {
  const s = ctx.state;
  const b = s.buildings.find((x) => x.id === id);
  if (!b) return fail('Nie ma takiego budynku.');
  const def = ctx.content.building(b.defId);
  if (def.fixed) return fail('Domu i budynku gospodarczego nie można rozebrać.');
  const cfg = ctx.content.balance.buildings;
  if (b.status === 'building') {
    const refund = Math.round(b.paid * cfg.cancelRefund);
    s.jobs = s.jobs.filter((j) => j.id !== b.jobId);
    s.buildings = s.buildings.filter((x) => x !== b);
    addCash(ctx, refund, 'building', `Anulowanie budowy: ${def.name}`);
    if (b.jobId) ctx.events.push({ type: 'JobCancelled', jobId: b.jobId });
    ctx.events.push({ type: 'BuildingRemoved', buildingId: b.id });
    log(ctx, `Przerwano budowę: ${def.name}. Zwrot ${fmtMoney(refund)} (materiały odsprzedane).`);
    return ok();
  }
  const herd = animalsBlockDemolish(ctx, def.id);
  if (herd) return fail(herd);
  for (const kind of ['grain', 'roots', 'hay', 'fuel', 'manure'] as const) {
    const cap = def.provides[kind] ?? 0;
    if (cap > 0 && capacity(ctx, kind) - cap + 1e-9 < stored(ctx, kind))
      return fail(
        `Najpierw opróżnij magazyn: ${STORAGE_NAMES[kind].toLowerCase()} – po rozbiórce zabraknie miejsca.`,
      );
  }
  const cost = Math.round(def.price * cfg.demolishFactor);
  if (s.cash < cost) return fail(`Rozbiórka kosztuje ${fmtMoney(cost)}.`);
  s.buildings = s.buildings.filter((x) => x !== b);
  addCash(ctx, -cost, 'building', `Rozbiórka: ${def.name}`);
  ctx.events.push({ type: 'BuildingRemoved', buildingId: b.id });
  log(ctx, `Rozebrano: ${def.name} (koszt ${fmtMoney(cost)}).`);
  return ok();
}

/** Raz na dobę: utrzymanie budynków (1. dnia miesiąca) i zużycie maszyn stojących pod gołym niebem. */
export function buildingsDaily(ctx: Ctx, dayOfMonth: number): void {
  const s = ctx.state;
  if (dayOfMonth === 1) {
    let cost = 0;
    for (const b of ready(ctx)) {
      const d = ctx.content.building(b.defId);
      cost += (d.price * d.maintenancePerYear) / 12;
    }
    if (cost >= 0.01) addCash(ctx, -cost, 'maintenance', 'Utrzymanie budynków');
  }
  const wear = ctx.content.balance.buildings.outdoorWearPerDay;
  if (wear <= 0) return;
  const roof = machinesUnderRoof(ctx);
  for (const m of Object.values(s.machines))
    if (!roof.has(m.id) && !m.busyJobId)
      m.condition = Math.max(0, Math.round((m.condition - wear) * 1000) / 1000);
}
