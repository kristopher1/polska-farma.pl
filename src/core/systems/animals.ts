import { perk } from './skills';
import { reservedPerDay } from './processing';
import type { AnimalDef, AnimalPlace } from '../content/schema';
import type { Ctx, Result } from '../ctx';
import { addCash, addInventory, fail, fmtAmount, fmtMoney, log, newId, ok } from '../ctx';
import { rngNext } from '../rng';
import type { AnimalGroup, AnimalsState } from '../state';
import { freeCapacity } from './buildings';
import { sellPrice } from './market';
import { animalCareHours } from './workers';

/**
 * Zwierzęta: dzienne żywienie z magazynu (najtańsza dostępna pasza), zdrowie, produkcja
 * (mleko i jaja odbierane okresowo, tucz do masy ubojowej), obornik, padnięcia, koszty bieżące.
 */

export function animalsState(ctx: Ctx): AnimalsState {
  return (ctx.state.animals ??= { groups: {}, pending: {}, lastCollect: {}, feedBlocked: [], lastFeed: {} });
}

export function group(ctx: Ctx, id: string): AnimalGroup {
  const g = (animalsState(ctx).groups[id] ??= { count: 0, health: 100, fed: 1 });
  if (ctx.content.animal(id).fattening) g.batches ??= [];
  return g;
}

/** Miejsca dla zwierząt danego rodzaju w gotowych budynkach. */
export function animalPlaces(ctx: Ctx, place: AnimalPlace): number {
  return (ctx.state.buildings ?? [])
    .filter((b) => b.status === 'ready')
    .reduce((a, b) => a + (ctx.content.building(b.defId).provides[place] ?? 0), 0);
}

/** Godziny obsługi stada dziennie. */
export function laborNeed(ctx: Ctx): number {
  return ctx.content.animals.reduce((a, d) => a + group(ctx, d.id).count * d.laborHoursPerDay, 0);
}

/** Pokrycie obsługi zwierząt (0–1): godziny gospodarza i oborowych / potrzeby stada. */
export function laborFactor(ctx: Ctx): number {
  const need = laborNeed(ctx);
  return need <= 0 ? 1 : Math.min(1, animalCareHours(ctx) / need);
}

/** Dzienne zapotrzebowanie całego stada na paszę treściwą i objętościową (kg). */
export function dailyNeed(ctx: Ctx): { grain: number; roughage: number } {
  const need = { grain: 0, roughage: 0 };
  for (const a of ctx.content.animals) {
    const n = group(ctx, a.id).count;
    need.grain += n * a.ration.grain * (1 + perk(ctx, 'feed'));
    need.roughage += n * a.ration.roughage * (1 + perk(ctx, 'feed'));
  }
  return need;
}

/** Pasze dostępne do skarmienia w danej grupie: od najtańszej (cena za jednostkę wartości paszowej). */
export function feedOrder(ctx: Ctx, grp: 'grain' | 'roughage'): string[] {
  const blocked = new Set(animalsState(ctx).feedBlocked);
  const perKg = (id: string) => {
    const c = ctx.content.commodity(id);
    const price = (ctx.state.market.prices[id] ?? c.basePrice) / (c.unit === 't' ? 1000 : 1);
    return price / c.feed!.value;
  };
  return ctx.content.commodities
    .filter((c) => c.feed?.group === grp && !blocked.has(c.id))
    .map((c) => c.id)
    .sort((a, b) => perKg(a) - perKg(b) || a.localeCompare(b));
}

/** Zapas paszy w kg wartości paszowej (do „na ile dni starczy”). */
export function feedStock(ctx: Ctx, grp: 'grain' | 'roughage'): number {
  let kg = 0;
  for (const id of feedOrder(ctx, grp)) {
    const c = ctx.content.commodity(id);
    const have = ctx.state.inventory[id] ?? 0;
    kg += have * (c.unit === 't' ? 1000 : 1) * c.feed!.value;
  }
  return kg;
}

/** Pobiera z magazynu `kg` wartości paszowej; zwraca, ile udało się pokryć. */
function consumeFeed(ctx: Ctx, grp: 'grain' | 'roughage', kg: number, used: Record<string, number>): number {
  let left = kg;
  for (const id of feedOrder(ctx, grp)) {
    if (left <= 1e-9) break;
    const c = ctx.content.commodity(id);
    const unitKg = c.unit === 't' ? 1000 : 1;
    const have = ctx.state.inventory[id] ?? 0;
    const availKg = have * unitKg * c.feed!.value;
    const takeKg = Math.min(availKg, left);
    if (takeKg <= 0) continue;
    const amount = takeKg / c.feed!.value / unitKg;
    addInventory(ctx, id, -amount);
    used[id] = (used[id] ?? 0) + amount;
    left -= takeKg;
  }
  return kg - Math.max(0, left);
}

/** Raz na dobę, po cenach (odbiory sprzedają po dzisiejszej cenie). */
export function animalsDaily(ctx: Ctx, day: number): void {
  const as = animalsState(ctx);
  const b = ctx.content.balance.animals;
  const used: Record<string, number> = {};
  let upkeep = 0;
  let manure = 0;
  // żywienie: najpierw krowy (najdroższe), potem tuczniki, kury – przy braku paszy głodują ostatnie w kolejce
  const order = [...ctx.content.animals].sort((x, y) => y.price - x.price);
  // ręce do pracy: przy braku obsługi spada wydajność i zdrowie
  const labor = laborFactor(ctx);
  for (const a of order) {
    const g = group(ctx, a.id);
    if (g.count <= 0) {
      g.fed = 1;
      continue;
    }
    let fed = 1;
    for (const grp of ['grain', 'roughage'] as const) {
      const need = g.count * a.ration[grp] * (1 + perk(ctx, 'feed'));
      if (need <= 0) continue;
      fed = Math.min(fed, consumeFeed(ctx, grp, need, used) / need);
    }
    g.fed = Math.round(fed * 1000) / 1000;
    g.health =
      fed >= 0.95
        ? Math.min(100, g.health + b.healthGainFed)
        : Math.max(0, g.health - b.healthLossUnfed * (1 - fed));
    if (labor < 0.8)
      g.health = Math.max(0, g.health - ctx.content.balance.workers.laborShortHealthLoss * (1 - labor));
    g.health = Math.round(g.health * 10) / 10;
    const eff = fed * labor * (0.5 + (0.5 * g.health) / 100) * (1 + perk(ctx, 'animalProduction'));
    if (a.product) {
      const k = a.product.commodity;
      as.pending[k] = Math.round(((as.pending[k] ?? 0) + g.count * a.product.perDay * eff) * 100) / 100;
    }
    if (a.fattening) growPigs(ctx, a, g, eff);
    upkeep += g.count * a.upkeepPerDay;
    manure += g.count * a.manurePerDay;
    deaths(ctx, a, g);
  }
  as.lastFeed = used;
  if (upkeep >= 0.01) addCash(ctx, -upkeep, 'animals', 'Koszty utrzymania zwierząt');
  if (manure > 0) {
    const free = Math.max(0, freeCapacity(ctx, 'manure'));
    const keep = Math.min(free, manure);
    if (keep > 0) addInventory(ctx, 'manure', keep);
    if (keep < manure && free <= 0 && day % 30 === 0)
      log(ctx, 'Płyta obornikowa pełna – obornik się marnuje. Rozrzuć go na polu albo postaw płytę.', 'bad');
  }
  collect(ctx, day);
}

function growPigs(ctx: Ctx, a: AnimalDef, g: AnimalGroup, eff: number): void {
  const f = a.fattening!;
  for (const bt of g.batches ?? []) {
    // przerośnięte tuczniki przestają przybierać (pasza się marnuje)
    if (bt.weightKg < f.maxKg) bt.weightKg = Math.min(f.maxKg, bt.weightKg + f.gainKgPerDay * eff);
    bt.weightKg = Math.round(bt.weightKg * 100) / 100;
    if (!bt.readyNotified && bt.weightKg >= f.readyKg) {
      bt.readyNotified = true;
      log(
        ctx,
        `Tuczniki gotowe do sprzedaży: ${bt.count} szt. po ok. ${Math.round(bt.weightKg)} kg.`,
        'good',
      );
      ctx.events.push({ type: 'AnimalsReady', animalId: a.id, count: bt.count });
    }
  }
}

function deaths(ctx: Ctx, a: AnimalDef, g: AnimalGroup): void {
  const b = ctx.content.balance.animals;
  const p = (g.health < b.sickHealth ? b.sickDeathChance : b.baseDeathChance) * (1 + perk(ctx, 'mortality'));
  const expected = g.count * p;
  let n = Math.floor(expected) + (rngNext(ctx.state.rng) < expected % 1 ? 1 : 0);
  n = Math.min(n, g.count);
  if (n <= 0) return;
  removeAnimals(g, n);
  log(
    ctx,
    `Padło: ${a.name.toLowerCase()} – ${n} szt.${g.health < b.sickHealth ? ' Wezwij weterynarza.' : ''}`,
    'bad',
  );
  ctx.events.push({ type: 'AnimalsDied', animalId: a.id, count: n });
}

/** Zmniejsza stado (tuczniki: od najmłodszych partii). */
function removeAnimals(g: AnimalGroup, n: number): void {
  g.count -= n;
  if (!g.batches) return;
  let left = n;
  for (const bt of [...g.batches].sort((x, y) => x.weightKg - y.weightKg)) {
    const k = Math.min(left, bt.count);
    bt.count -= k;
    left -= k;
    if (!left) break;
  }
  g.batches = g.batches.filter((bt) => bt.count > 0);
}

/** Odbiór mleka (co 2 dni) i jaj (co tydzień) – sprzedaż po dzisiejszej cenie. */
function collect(ctx: Ctx, day: number): void {
  const as = animalsState(ctx);
  for (const a of ctx.content.animals) {
    if (!a.product) continue;
    const k = a.product.commodity;
    const last = as.lastCollect[k] ?? day;
    if (as.lastCollect[k] === undefined) as.lastCollect[k] = day;
    if (day - last < a.product.collectEveryDays) continue;
    as.lastCollect[k] = day;
    const amount = Math.floor(as.pending[k] ?? 0);
    if (amount <= 0) continue;
    as.pending[k] = Math.round(((as.pending[k] ?? 0) - amount) * 100) / 100;
    const cd = ctx.content.commodity(k);
    // część zostaje w gospodarstwie dla serowarni / sklepu (zapas na okres między odbiorami)
    const want = reservedPerDay(ctx, k) * a.product.collectEveryDays - (ctx.state.inventory[k] ?? 0);
    const keep = Math.max(0, Math.min(amount, Math.floor(want)));
    if (keep > 0) addInventory(ctx, k, keep);
    if (amount - keep <= 0) continue;
    const value = Math.round((amount - keep) * sellPrice(ctx, k) * 100) / 100;
    addCash(ctx, value, 'sale', `Odbiór: ${cd.name} ${fmtAmount(amount - keep, cd.unit)}`);
    ctx.events.push({ type: 'CommoditySold', commodity: k, amount: amount - keep, value });
  }
}

export function buyAnimals(ctx: Ctx, id: string, count: number): Result {
  const a = ctx.content.animal(id);
  if (!Number.isInteger(count) || count <= 0) return fail('Podaj liczbę sztuk.');
  const g = group(ctx, id);
  const places = animalPlaces(ctx, a.place);
  if (g.count + count > places)
    return fail(
      places > 0
        ? `Brak miejsca: ${a.name.toLowerCase()} ${g.count}/${places}. Postaw większy budynek.`
        : `Najpierw postaw budynek dla zwierząt (${a.name.toLowerCase()}) – panel Budowa.`,
    );
  const cost = count * a.price;
  if (ctx.state.cash < cost) return fail(`Za mało pieniędzy: ${fmtMoney(cost)}.`);
  addCash(ctx, -cost, 'animals', `Zakup: ${a.name} ${count} szt.`);
  const h0 = ctx.content.balance.animals.newAnimalHealth;
  g.health = Math.round(((g.health * g.count + h0 * count) / (g.count + count)) * 10) / 10;
  g.count += count;
  if (a.fattening)
    g.batches!.push({
      id: newId(ctx, 'p'),
      count,
      weightKg: a.fattening.startKg,
      boughtTick: ctx.state.clock.tick,
      readyNotified: false,
    });
  log(ctx, `Kupiono: ${a.name.toLowerCase()} ${count} szt. za ${fmtMoney(cost)}.`, 'good');
  return ok();
}

/** Wartość sprzedaży: tuczniki wg masy partii i ceny żywca, pozostałe – stała cena za sztukę. */
export function saleValue(ctx: Ctx, id: string, count: number, batchId?: string): number {
  const a = ctx.content.animal(id);
  if (a.fattening) {
    const bt = group(ctx, id).batches!.find((x) => x.id === batchId);
    if (!bt) return 0;
    return Math.round(count * bt.weightKg * sellPrice(ctx, a.fattening.commodity));
  }
  return Math.round(count * a.saleValue * (0.6 + (0.4 * group(ctx, id).health) / 100));
}

export function sellAnimals(ctx: Ctx, id: string, count: number, batchId?: string): Result {
  const a = ctx.content.animal(id);
  const g = group(ctx, id);
  if (!Number.isInteger(count) || count <= 0) return fail('Podaj liczbę sztuk.');
  if (a.fattening) {
    const bt = g.batches!.find((x) => x.id === batchId);
    if (!bt) return fail('Wybierz partię tuczników.');
    if (count > bt.count) return fail(`W partii jest ${bt.count} szt.`);
    const value = saleValue(ctx, id, count, batchId);
    const kg = Math.round(count * bt.weightKg);
    bt.count -= count;
    g.count -= count;
    g.batches = g.batches!.filter((x) => x.count > 0);
    addCash(ctx, value, 'sale', `Sprzedaż żywca: ${count} szt. (${kg} kg)`);
    log(ctx, `Sprzedano ${count} tuczników (${kg} kg) za ${fmtMoney(value)}.`, 'good');
    return ok();
  }
  if (count > g.count) return fail(`Masz ${g.count} szt.`);
  const value = saleValue(ctx, id, count);
  g.count -= count;
  addCash(ctx, value, 'sale', `Sprzedaż: ${a.name} ${count} szt.`);
  log(ctx, `Sprzedano: ${a.name.toLowerCase()} ${count} szt. za ${fmtMoney(value)}.`, 'good');
  return ok();
}

export function vetCost(ctx: Ctx, id: string): number {
  return Math.round(group(ctx, id).count * ctx.content.animal(id).vetCostPerHead);
}

export function callVet(ctx: Ctx, id: string): Result {
  const a = ctx.content.animal(id);
  const g = group(ctx, id);
  if (g.count <= 0) return fail('Nie masz tych zwierząt.');
  const target = ctx.content.balance.animals.vetHealth;
  if (g.health >= target) return fail('Zwierzęta są zdrowe.');
  const cost = vetCost(ctx, id);
  if (ctx.state.cash < cost) return fail(`Weterynarz kosztuje ${fmtMoney(cost)}.`);
  addCash(ctx, -cost, 'animals', `Weterynarz: ${a.name.toLowerCase()}`);
  g.health = target;
  log(ctx, `Weterynarz obejrzał ${a.name.toLowerCase()} (${fmtMoney(cost)}).`, 'good');
  return ok();
}

export function setFeedBlocked(ctx: Ctx, commodity: string, blocked: boolean): Result {
  const c = ctx.content.commodity(commodity);
  if (!c.feed) return fail('To nie jest pasza.');
  const as = animalsState(ctx);
  as.feedBlocked = as.feedBlocked.filter((x) => x !== commodity);
  if (blocked) as.feedBlocked.push(commodity);
  return ok();
}

/** Ile miejsc dla zwierząt zostałoby po rozbiórce budynku (null = rozbiórka nie odbiera miejsc zajętych). */
export function animalsBlockDemolish(ctx: Ctx, defId: string): string | null {
  const def = ctx.content.building(defId);
  for (const a of ctx.content.animals) {
    const p = def.provides[a.place] ?? 0;
    if (p > 0 && animalPlaces(ctx, a.place) - p < group(ctx, a.id).count)
      return `Najpierw sprzedaj część zwierząt (${a.name.toLowerCase()}) – po rozbiórce zabraknie dla nich miejsca.`;
  }
  return null;
}

/** Wartość stada (do majątku netto). */
export function herdValue(ctx: Ctx): number {
  let v = 0;
  for (const a of ctx.content.animals) {
    const g = group(ctx, a.id);
    if (a.fattening) for (const bt of g.batches ?? []) v += saleValue(ctx, a.id, bt.count, bt.id);
    else v += saleValue(ctx, a.id, g.count);
  }
  return v;
}
