import { perk } from './skills';
import type { Ctx } from '../ctx';
import { rngNormal } from '../rng';
import { tickToDate, TICKS_PER_DAY } from '../time';

const HISTORY_DAYS = 730;

/** Docelowa cena sezonowa: spadek w żniwa (lipiec–wrzesień), odbicie zimą i wiosną. */
export function seasonalTarget(base: number, dip: number, dayOfYear: number): number {
  // minimum ok. 10 sierpnia (dzień 221), maksimum pół roku później
  const phase = ((dayOfYear - 221) / 365) * 2 * Math.PI;
  return base * (1 - dip * Math.cos(phase));
}

/**
 * Ceny skupu: błądzenie losowe w skali logarytmicznej z powrotem do ceny sezonowej
 * (proces Ornsteina–Uhlenbecka). Deterministyczne dzięki RNG ze stanu gry.
 */
export function updatePrices(ctx: Ctx, dayIndex: number): void {
  const doy = tickToDate(dayIndex * TICKS_PER_DAY).dayOfYear;
  const m = ctx.state.market;
  for (const c of ctx.content.commodities) {
    if (!c.sellable && !c.marketPrice) continue;
    const target = seasonalTarget(c.basePrice, c.harvestDip, doy);
    const prev = m.prices[c.id] ?? target;
    const logP =
      Math.log(prev) + 0.04 * (Math.log(target) - Math.log(prev)) + rngNormal(ctx.state.rng, 0, c.sigma);
    const price = Math.round(Math.exp(logP) * 100) / 100;
    m.prices[c.id] = price;
    const h = (m.history[c.id] ??= []);
    h.push([dayIndex, price]);
    if (h.length > HISTORY_DAYS) h.splice(0, h.length - HISTORY_DAYS);
  }
}

/** Cena zakupu materiałów: stała z katalogu albo dzienne notowanie (np. olej napędowy). */
export function buyPrice(ctx: Ctx, commodity: string): number {
  const c = ctx.content.commodity(commodity);
  const p = c.marketPrice ? (ctx.state.market.prices[commodity] ?? c.basePrice) : c.basePrice;
  const k = 1 + perk(ctx, 'buyPrice');
  return k === 1 ? p : Math.round(p * k * 100) / 100;
}

/** Cena oleju napędowego na stacji (z narzutem) – za paliwo, którego brakuje w zbiorniku. */
export function stationFuelPrice(ctx: Ctx): number {
  const p = buyPrice(ctx, 'diesel') * (1 + ctx.content.balance.fuel.stationPremium);
  return Math.round(p * 100) / 100;
}

/** Cena skupu dla gracza: notowanie rynkowe × mnożnik poziomu trudności. */
export function sellPrice(ctx: Ctx, commodity: string): number {
  const base = ctx.state.market.prices[commodity] ?? ctx.content.commodity(commodity).basePrice;
  const diff = ctx.content.balance.difficulty[ctx.state.meta.difficulty ?? 'normal'].sellPrice;
  return Math.round(base * diff * (1 + perk(ctx, 'sellPrice')) * 100) / 100;
}
