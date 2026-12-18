import type { Ctx } from '../ctx';
import { addCash, log } from '../ctx';
import { rngNormal } from '../rng';
import { dateToTick, formatDate, tickToDate, TICKS_PER_DAY } from '../time';
import { landValue } from './land';
import { herdValue } from './animals';
import { bankMonthly, subsidiesDaily, totalDebt } from './bank';

/**
 * Ekonomia gospodarstwa: koniunktura na rynku ziemi, dzierżawy, odsetki, podatek rolny
 * i dzienne migawki majątku (do wykresów w finansach).
 */

/** Dzienna zmiana indeksu cen ziemi: trend wzrostowy + szum, z powrotem do ścieżki trendu. */
export function updateLandIndex(ctx: Ctx, day: number): void {
  const b = ctx.content.balance.land;
  const e = ctx.state.economy;
  const years = (ctx.state.clock.tick - ctx.state.meta.startTick) / (365 * TICKS_PER_DAY);
  const trendPath = Math.exp(b.trendPerYear * Math.max(0, years));
  const x = Math.log(e.landIndex),
    target = Math.log(trendPath);
  const dt = 1 / 365;
  const next =
    x + b.meanReversion * (target - x) * dt + b.sigmaPerYear * Math.sqrt(dt) * rngNormal(ctx.state.rng, 0, 1);
  e.landIndex = Math.round(Math.exp(next) * 10000) / 10000;
  if (day % 7 === 0) {
    e.landHistory.push([day, e.landIndex]);
    if (e.landHistory.length > 260) e.landHistory.shift();
  }
}

/** Czynsz roczny proponowany za działkę (zależny od wartości ziemi i koniunktury). */
export function leaseRent(ctx: Ctx, parcelId: string): number {
  return Math.max(100, Math.round((landValue(ctx, parcelId) * ctx.content.balance.land.rentRate) / 10) * 10);
}

/** Koniec dzierżawy: 1. dzień miesiąca leaseEndMonth po `leaseYears` latach (po żniwach). */
export function leaseEndTick(ctx: Ctx): number {
  const b = ctx.content.balance.land;
  const d = tickToDate(ctx.state.clock.tick);
  const endYear = d.year + b.leaseYears - (d.month < b.leaseEndMonth ? 1 : 0);
  return dateToTick(endYear, b.leaseEndMonth, 1, 6);
}

/** Płatności czynszu, przypomnienia i zakończenia umów. */
function processLeases(ctx: Ctx): void {
  const now = ctx.state.clock.tick;
  for (const [id, st] of Object.entries(ctx.state.parcels)) {
    const l = st.lease;
    if (!l) continue;
    const nr = ctx.world.parcel(id).nr;
    if (now >= l.untilTick) {
      delete st.lease;
      st.owner = 'npc';
      if (st.crop) log(ctx, `Dzierżawa działki ${nr} wygasła – uprawa przechodzi na właściciela.`, 'bad');
      else log(ctx, `Dzierżawa działki ${nr} wygasła. Działka wraca do właściciela.`);
      st.crop = null;
      if (st.meadow) {
        st.meadow.swath = null;
        st.meadow.bales = null;
      }
      ctx.events.push({ type: 'LeaseEnded', parcelId: id });
      continue;
    }
    if (!l.warned && l.untilTick - now <= 30 * TICKS_PER_DAY) {
      l.warned = true;
      log(
        ctx,
        `Za miesiąc (${formatDate(l.untilTick)}) kończy się dzierżawa działki ${nr}. Zbierz plony przed końcem umowy.`,
        'bad',
      );
    }
    if (now >= l.nextPaymentTick) {
      addCash(ctx, -l.rentPerYear, 'rent', `Czynsz dzierżawny za działkę ${nr}`);
      l.nextPaymentTick += 365 * TICKS_PER_DAY;
    }
  }
}

/** Odsetki od dodatniego salda – 1. dnia miesiąca. */
function monthlyInterest(ctx: Ctx): void {
  const r = ctx.content.balance.finance.interestRatePerYear;
  if (ctx.state.cash <= 0 || r <= 0) return;
  const v = Math.round(((ctx.state.cash * r) / 12) * 100) / 100;
  if (v >= 0.01) addCash(ctx, v, 'interest', 'Odsetki od lokaty');
}

/** Rata podatku rolnego od użytków rolnych na własność (bez dzierżaw). */
function agriTax(ctx: Ctx): void {
  const f = ctx.content.balance.finance;
  let ha = 0;
  for (const [id, st] of Object.entries(ctx.state.parcels)) {
    if (st.owner !== 'player' || st.lease) continue;
    const wp = ctx.world.parcel(id);
    if (wp.landUse === 'arable' || wp.landUse === 'meadow') ha += wp.areaHa;
  }
  const v = Math.round(((ha * f.agriTaxPerHaYear) / f.taxInstallments.length) * 100) / 100;
  if (v > 0)
    addCash(
      ctx,
      -v,
      'tax',
      `Podatek rolny – rata (${ha.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} ha)`,
    );
}

/** Wartość odsprzedaży maszyny (zależna od stanu technicznego). */
export function machineValue(ctx: Ctx, machineId: string): number {
  const m = ctx.state.machines[machineId]!;
  const r = ctx.content.balance.finance.machineResale;
  return Math.round(ctx.content.machine(m.defId).price * (r.base + (r.perCondition * m.condition) / 100));
}

/** Majątek netto: gotówka + ziemia na własność + maszyny + zapasy po cenach skupu / zakupu. */
export function netWorth(ctx: Ctx): {
  cash: number;
  land: number;
  machines: number;
  stock: number;
  animals: number;
  debt: number;
  total: number;
} {
  const s = ctx.state;
  let land = 0;
  for (const [id, st] of Object.entries(s.parcels))
    if (st.owner === 'player' && !st.lease) land += landValue(ctx, id);
  let machines = 0;
  for (const id of Object.keys(s.machines)) machines += machineValue(ctx, id);
  let stock = 0;
  for (const [k, v] of Object.entries(s.inventory))
    stock += v * (s.market.prices[k] ?? ctx.content.commodity(k).basePrice);
  const animals = herdValue(ctx);
  const debt = totalDebt(ctx);
  const total = Math.round(s.cash + land + machines + stock + animals - debt);
  return { cash: s.cash, land, machines, stock: Math.round(stock), animals, debt, total };
}

/** Wywoływane raz na dobę (po cenach). */
export function economyDaily(ctx: Ctx, day: number): void {
  updateLandIndex(ctx, day);
  const d = tickToDate(ctx.state.clock.tick);
  processLeases(ctx);
  if (d.day === 1) {
    monthlyInterest(ctx);
    bankMonthly(ctx);
  }
  subsidiesDaily(ctx);
  if (ctx.content.balance.finance.taxInstallments.some(([m, dd]) => m === d.month && dd === d.day))
    agriTax(ctx);
  const e = ctx.state.economy;
  e.daily.push([day, Math.round(ctx.state.cash), netWorth(ctx).total]);
  const max = ctx.content.balance.finance.statsDays;
  if (e.daily.length > max) e.daily.splice(0, e.daily.length - max);
}
