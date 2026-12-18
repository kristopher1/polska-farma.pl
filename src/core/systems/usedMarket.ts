import type { Ctx } from '../ctx';
import { newId } from '../ctx';
import { rngNext, rngNormal, rngRange } from '../rng';
import type { UsedListing } from '../state';
import { TICKS_PER_DAY } from '../time';
import { machineValue } from './economy';

/**
 * Giełda maszyn używanych. Oferty pojawiają się losowo (RNG gry) i wygasają po kilku tygodniach.
 * Cena wynika z wartości rynkowej maszyny w danym stanie (jak przy odsprzedaży) ± targowanie.
 */

/** Ile handlarz zapłaci graczowi za maszynę (wartość rynkowa minus marża). */
export function dealerOffer(ctx: Ctx, machineId: string): number {
  const margin = ctx.content.balance.usedMarket.dealerMargin;
  return Math.round((machineValue(ctx, machineId) * (1 - margin)) / 10) * 10;
}

/** Cena oferty na giełdzie: wartość rynkowa w danym stanie ± targowanie (`jitter`). */
export function usedPrice(ctx: Ctx, defId: string, condition: number, jitter = 0): number {
  const r = ctx.content.balance.finance.machineResale;
  const base = ctx.content.machine(defId).price * (r.base + (r.perCondition * condition) / 100);
  return Math.max(100, Math.round((base * (1 + jitter)) / 100) * 100);
}

function makeListing(ctx: Ctx): UsedListing {
  const b = ctx.content.balance.usedMarket;
  const rng = ctx.state.rng;
  const defs = ctx.content.machines;
  // losowanie ważone epoką: na giełdzie najwięcej starszych maszyn, nowe zachodnie rzadko
  const weight = (t: string) => b.tierWeights?.[t] ?? 1;
  const total = defs.reduce((a, d) => a + weight(d.tier), 0);
  let pick = rngNext(rng) * total;
  const def = defs.find((d) => (pick -= weight(d.tier)) < 0) ?? defs[defs.length - 1]!;
  const condition = Math.round(rngRange(rng, b.condition[0], b.condition[1]));
  const hours = Math.round((100 - condition) * b.hoursPerConditionPoint * rngRange(rng, 0.7, 1.3));
  const jitter = Math.max(-b.maxJitter, Math.min(b.maxJitter, rngNormal(rng, 0, b.priceNoise)));
  const days = Math.round(rngRange(rng, b.lifeDays[0], b.lifeDays[1]));
  return {
    id: newId(ctx, 'u'),
    defId: def.id,
    condition,
    hours,
    price: usedPrice(ctx, def.id, condition, jitter),
    untilTick: ctx.state.clock.tick + days * TICKS_PER_DAY,
  };
}

/** Dzienna zmiana ofert: wygasanie i nowe ogłoszenia. `initial` – zapełnienie giełdy na start gry. */
export function usedMarketDaily(ctx: Ctx, initial: boolean): void {
  const b = ctx.content.balance.usedMarket;
  const s = ctx.state;
  s.usedMachines ??= [];
  const now = s.clock.tick;
  s.usedMachines = s.usedMachines.filter((l) => l.untilTick > now);
  if (initial) {
    while (s.usedMachines.length < Math.ceil(b.maxListings * 0.6)) s.usedMachines.push(makeListing(ctx));
    return;
  }
  if (s.usedMachines.length < b.maxListings && rngNext(s.rng) < b.newChancePerDay)
    s.usedMachines.push(makeListing(ctx));
}
