import type { Ctx, Result } from '../ctx';
import { addCash, addInventory, fail, fmtAmount, fmtMoney, ok } from '../ctx';
import type { BuildingDef } from '../content/schema';
import type { BuildingInstance } from '../state';
import { sellPrice } from './market';
import { addXp } from './skills';

/**
 * Przetwórstwo na siedlisku: śrutownik (zboże → mieszanka), tłocznia (rzepak → olej + makuch),
 * serowarnia (mleko → ser) i sklep przy gospodarstwie (sprzedaż bezpośrednia z narzutem).
 * Wszystko raz na dobę, z magazynu gospodarstwa.
 */

const ready = (ctx: Ctx) => (ctx.state.buildings ?? []).filter((b) => b.status === 'ready' && !b.paused);

export function processors(ctx: Ctx): { b: BuildingInstance; def: BuildingDef }[] {
  return ready(ctx)
    .map((b) => ({ b, def: ctx.content.building(b.defId) }))
    .filter((x) => x.def.process || x.def.shop);
}

/**
 * Ile towaru „odbieranego” (mleko, jaja) zatrzymać w gospodarstwie na dobę – dla przetwórni
 * i sklepu – zamiast oddać w skupie.
 */
export function reservedPerDay(ctx: Ctx, commodity: string): number {
  let v = 0;
  for (const { b, def } of processors(ctx)) {
    if (def.process && def.process.inputs.includes(commodity) && (!b.input || b.input === commodity))
      v += def.process.ratePerDay;
    if (def.shop) v += def.shop.demand[commodity] ?? 0;
  }
  return v;
}

/** Surowiec, który przetwórnia przerobi dziś: wybrany albo najtańszy dostępny. */
export function pickInput(ctx: Ctx, b: BuildingInstance, def: BuildingDef): string | null {
  const p = def.process!;
  const inv = ctx.state.inventory;
  const opts = (b.input ? [b.input] : p.inputs).filter((id) => (inv[id] ?? 0) > 1e-6);
  if (!opts.length) return null;
  return opts.sort((x, y) => sellPrice(ctx, x) - sellPrice(ctx, y))[0]!;
}

export function processingDaily(ctx: Ctx): void {
  const inv = ctx.state.inventory;
  let cost = 0;
  const made: string[] = [];
  for (const { b, def } of processors(ctx)) {
    if (!def.process) continue;
    const input = pickInput(ctx, b, def);
    if (!input) continue;
    const amount = Math.min(def.process.ratePerDay, inv[input] ?? 0);
    if (amount <= 1e-6) continue;
    addInventory(ctx, input, -amount);
    for (const o of def.process.outputs)
      addInventory(ctx, o.commodity, Math.round(amount * o.per * 1000) / 1000);
    cost += amount * def.process.costPerUnit;
    addXp(ctx, amount * (def.process.costPerUnit / 30));
    made.push(def.name);
  }
  if (cost >= 0.01)
    addCash(ctx, -cost, 'processing', `Przetwórstwo (energia, opakowania): ${made.join(', ')}`);
  shopDaily(ctx);
}

function shopDaily(ctx: Ctx): void {
  const inv = ctx.state.inventory;
  for (const { def } of processors(ctx)) {
    if (!def.shop) continue;
    let total = 0;
    const sold: string[] = [];
    for (const [k, demand] of Object.entries(def.shop.demand)) {
      const n = Math.min(demand, inv[k] ?? 0);
      if (n <= 1e-6) continue;
      const cd = ctx.content.commodity(k);
      const amount = cd.unit === 'szt' ? Math.floor(n) : Math.round(n * 1000) / 1000;
      if (amount <= 0) continue;
      addInventory(ctx, k, -amount);
      total += amount * sellPrice(ctx, k) * def.shop.premium;
      sold.push(`${cd.name.toLowerCase()} ${fmtAmount(amount, cd.unit)}`);
    }
    if (total >= 0.01) addCash(ctx, total, 'shop', `Sklep przy gospodarstwie: ${sold.join(', ')}`);
  }
}

export function setProcessor(
  ctx: Ctx,
  buildingId: string,
  opts: { paused?: boolean; input?: string | null },
): Result {
  const b = (ctx.state.buildings ?? []).find((x) => x.id === buildingId);
  if (!b) return fail('Nie ma takiego budynku.');
  const def = ctx.content.building(b.defId);
  if (!def.process && !def.shop) return fail('To nie jest przetwórnia.');
  if (opts.paused !== undefined) b.paused = opts.paused;
  if (opts.input !== undefined) {
    if (opts.input === null) delete b.input;
    else if (!def.process?.inputs.includes(opts.input)) return fail('Ten surowiec nie pasuje do przetwórni.');
    else b.input = opts.input;
  }
  return ok();
}

/** Opis opłacalności przerobu 1 jednostki surowca po dzisiejszych cenach (do UI). */
export function marginPerUnit(ctx: Ctx, def: BuildingDef, input: string): { value: number; raw: number } {
  const p = def.process!;
  const value = p.outputs.reduce((a, o) => a + o.per * sellPrice(ctx, o.commodity), 0) - p.costPerUnit;
  return { value, raw: sellPrice(ctx, input) };
}
export const fmtMargin = (v: number) => fmtMoney(v);
