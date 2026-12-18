import { perk } from './skills';
import type { Ctx, Result } from '../ctx';
import { addCash, fail, fmtMoney, log, newId, ok } from '../ctx';
import type { FinanceState, Loan } from '../state';
import { dateToTick, dayOfYearOf, formatDate, MONTH_NAMES_GEN, tickToDate } from '../time';
import { herdValue } from './animals';
import { landValue } from './land';
import { machineValue } from './economy';
import { playerParcelEntries } from '../parcelIndex';

/**
 * Bank i ARiMR: kredyty z ratą annuitetową płatną 1. dnia miesiąca, debet z odsetkami karnymi,
 * dopłaty obszarowe (wniosek wiosną, zaliczka w październiku, reszta w grudniu).
 */

export function financeState(ctx: Ctx): FinanceState {
  return (ctx.state.finance ??= { loans: [], claims: [] });
}

/** Rata annuitetowa. */
export function annuity(principal: number, ratePerYear: number, months: number): number {
  const r = ratePerYear / 12;
  if (r <= 0) return principal / months;
  return (principal * r) / (1 - Math.pow(1 + r, -months));
}

export function totalDebt(ctx: Ctx): number {
  return financeState(ctx).loans.reduce((a, l) => a + l.balance, 0);
}

/** Majątek pod zastaw: ziemia na własność, maszyny, budynki (część ceny), stado. */
export function collateral(ctx: Ctx): number {
  const s = ctx.state;
  let v = 0;
  for (const [id, st] of playerParcelEntries(s)) if (!st.lease) v += landValue(ctx, id);
  for (const id of Object.keys(s.machines)) v += machineValue(ctx, id);
  const bf = ctx.content.balance.loans.buildingValueFactor;
  for (const b of s.buildings ?? []) if (b.status === 'ready') v += ctx.content.building(b.defId).price * bf;
  return v + herdValue(ctx);
}

/** Ile jeszcze bank pożyczy. */
export function creditLimit(ctx: Ctx): number {
  const cap = ctx.content.balance.loans.capacityFactor * collateral(ctx) - totalDebt(ctx);
  return Math.max(0, Math.floor(cap / 100) * 100);
}

export function takeLoan(ctx: Ctx, kind: Loan['kind'], amount: number, months: number): Result {
  const b = ctx.content.balance.loans;
  const prod = b[kind];
  if (!Number.isInteger(months) || months < prod.minMonths || months > prod.maxMonths)
    return fail(`${prod.name}: okres od ${prod.minMonths} do ${prod.maxMonths} miesięcy.`);
  if (!(amount >= b.minAmount)) return fail(`Minimalna kwota kredytu to ${fmtMoney(b.minAmount)}.`);
  const limit = creditLimit(ctx);
  if (amount > limit)
    return fail(
      `Bank odmówił: zdolność kredytowa ${fmtMoney(limit)}. Zastawem jest ziemia, maszyny, budynki i stado.`,
    );
  const rate = Math.max(0.005, prod.rate + perk(ctx, 'loanRate'));
  const payment = Math.round(annuity(amount, rate, months) * 100) / 100;
  const loan: Loan = {
    id: newId(ctx, 'k'),
    kind,
    principal: amount,
    balance: amount,
    ratePerYear: rate,
    months,
    monthsLeft: months,
    payment,
    startTick: ctx.state.clock.tick,
  };
  financeState(ctx).loans.push(loan);
  addCash(ctx, amount, 'loan', `${prod.name} (${months} mies.)`);
  log(
    ctx,
    `Bank udzielił: ${prod.name.toLowerCase()} ${fmtMoney(amount)}, rata ${fmtMoney(payment)}/mies.`,
    'good',
  );
  return ok();
}

export function earlyRepayCost(ctx: Ctx, loan: Loan): number {
  return Math.round(loan.balance * (1 + ctx.content.balance.loans.earlyFee) * 100) / 100;
}

export function repayLoan(ctx: Ctx, id: string): Result {
  const fs = financeState(ctx);
  const loan = fs.loans.find((l) => l.id === id);
  if (!loan) return fail('Nie ma takiego kredytu.');
  const cost = earlyRepayCost(ctx, loan);
  if (ctx.state.cash < cost) return fail(`Spłata wymaga ${fmtMoney(cost)} (z prowizją).`);
  fs.loans = fs.loans.filter((l) => l !== loan);
  addCash(ctx, -cost, 'loan-payment', `Wcześniejsza spłata kredytu (z prowizją)`);
  log(ctx, `Spłacono kredyt przed terminem: ${fmtMoney(cost)}.`, 'good');
  return ok();
}

/** 1. dnia miesiąca: raty kredytów i odsetki karne od debetu. */
export function bankMonthly(ctx: Ctx): void {
  const fs = financeState(ctx);
  for (const l of [...fs.loans]) {
    const interest = Math.round(l.balance * (l.ratePerYear / 12) * 100) / 100;
    const pay = l.monthsLeft <= 1 ? Math.round((l.balance + interest) * 100) / 100 : l.payment;
    l.balance = Math.max(0, Math.round((l.balance + interest - pay) * 100) / 100);
    l.monthsLeft--;
    addCash(ctx, -pay, 'loan-payment', `Rata kredytu (odsetki ${fmtMoney(interest)})`);
    if (l.monthsLeft <= 0 || l.balance <= 0.01) {
      fs.loans = fs.loans.filter((x) => x !== l);
      log(ctx, `Spłacono kredyt (${fmtMoney(l.principal)}).`, 'good');
    }
  }
  if (ctx.state.cash < 0) {
    const r = ctx.content.balance.loans.overdraftRate;
    const v = Math.round(((-ctx.state.cash * r) / 12) * 100) / 100;
    if (v >= 0.01) {
      addCash(ctx, -v, 'interest', 'Odsetki karne od debetu');
      log(ctx, `Konto na minusie – bank pobrał odsetki karne ${fmtMoney(v)}.`, 'bad');
    }
  }
}

// ── dopłaty ──

const isFarmland = (ctx: Ctx, id: string) => {
  const u = ctx.world.parcel(id).landUse;
  return u === 'arable' || u === 'meadow';
};

/** Działki, na których gracz gospaduje (własne i dzierżawione użytki rolne). */
export function farmedParcels(ctx: Ctx): string[] {
  return playerParcelEntries(ctx.state)
    .filter(([id]) => isFarmland(ctx, id))
    .map(([id]) => id);
}

export function inSubsidyWindow(ctx: Ctx): boolean {
  const [[m0, d0], [m1, d1]] = ctx.content.balance.subsidies.window;
  const d = tickToDate(ctx.state.clock.tick);
  const k = d.month * 100 + d.day;
  return k >= m0 * 100 + d0 && k <= m1 * 100 + d1;
}

export function currentClaim(ctx: Ctx) {
  const y = tickToDate(ctx.state.clock.tick).year;
  return financeState(ctx).claims.find((c) => c.year === y) ?? null;
}

/** Kwota dopłat za zestaw działek (tylko aktywne w danym roku, jeśli `onlyActive`). */
export function subsidyAmount(
  ctx: Ctx,
  parcels: string[],
  year: number,
  onlyActive: boolean,
): { ha: number; basic: number; redistributive: number; eco: number; total: number } {
  const b = ctx.content.balance.subsidies;
  let ha = 0,
    ecoHa = 0;
  for (const id of parcels) {
    const st = ctx.state.parcels[id];
    if (!st || st.owner !== 'player') continue;
    if (onlyActive && st.activeYear !== year) continue;
    const a = ctx.world.parcel(id).areaHa;
    ha += a;
    if (st.ecoYear === year) ecoHa += a;
  }
  const basic = ha * b.basicPerHa;
  const redistributive = Math.min(ha, b.redistributiveMaxHa) * b.redistributivePerHa;
  const eco = ecoHa * b.ecoManurePerHa;
  const total = Math.round((basic + redistributive + eco) * 100) / 100;
  return { ha, basic, redistributive, eco, total };
}

export function applySubsidy(ctx: Ctx): Result {
  const b = ctx.content.balance.subsidies;
  if (!inSubsidyWindow(ctx))
    return fail(
      `Wnioski przyjmowane od ${b.window[0][1]}.${String(b.window[0][0]).padStart(2, '0')} do ${b.window[1][1]}.${String(b.window[1][0]).padStart(2, '0')}.`,
    );
  if (currentClaim(ctx)) return fail('Wniosek na ten rok został już złożony.');
  const parcels = farmedParcels(ctx);
  const ha = parcels.reduce((a, id) => a + ctx.world.parcel(id).areaHa, 0);
  if (ha + 1e-9 < b.minHa)
    return fail(
      `Dopłaty przysługują od ${b.minHa} ha użytków rolnych – masz ${ha.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} ha. Kup albo wydzierżaw ziemię.`,
    );
  const year = tickToDate(ctx.state.clock.tick).year;
  financeState(ctx).claims.push({
    year,
    appliedTick: ctx.state.clock.tick,
    parcels,
    advancePaid: 0,
    finalPaid: false,
  });
  const est = subsidyAmount(ctx, parcels, year, false);
  log(
    ctx,
    `Złożono wniosek o dopłaty: ${est.ha.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} ha, ok. ${fmtMoney(est.total)} ` +
      `(zaliczka ${formatDate(dateToTick(year, b.advanceDate[0], b.advanceDate[1], 0))}). Uprawiaj zgłoszone działki!`,
    'good',
  );
  return ok();
}

/** Codziennie: przypomnienie o wniosku, wypłata zaliczki i reszty. */
/** Przypomnienia o naborze: pierwszy dzień, tydzień przed końcem i ostatni dzień – gdy brak wniosku. */
function subsidyReminders(ctx: Ctx): void {
  const b = ctx.content.balance.subsidies;
  const doy = tickToDate(ctx.state.clock.tick).dayOfYear;
  const start = dayOfYearOf(b.window[0][0], b.window[0][1]);
  const end = dayOfYearOf(b.window[1][0], b.window[1][1]);
  if (doy !== start && doy !== end - 7 && doy !== end) return;
  const md = (w: [number, number]) => `${w[1]} ${MONTH_NAMES_GEN[w[0] - 1]}`;
  const ha = farmedParcels(ctx).reduce((a, id) => a + ctx.world.parcel(id).areaHa, 0);
  const missing = b.minHa - ha;
  const when =
    doy === start
      ? `Ruszył nabór wniosków o dopłaty – potrwa do ${md(b.window[1])}.`
      : doy === end
        ? 'Dziś ostatni dzień naboru wniosków o dopłaty!'
        : `Za tydzień (${md(b.window[1])}) kończy się nabór wniosków o dopłaty.`;
  const what =
    missing > 1e-9
      ? ` Masz ${ha.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} ha – brakuje ` +
        `${missing.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} ha do minimum ${b.minHa} ha. Kup albo weź w dzierżawę działkę.`
      : ' Złóż wniosek w panelu Bank i dopłaty.';
  log(ctx, when + what, 'bad');
  ctx.events.push({ type: 'Reminder', text: when + what });
}

export function subsidiesDaily(ctx: Ctx): void {
  const b = ctx.content.balance.subsidies;
  const d = tickToDate(ctx.state.clock.tick);
  const claim = currentClaim(ctx);
  if (!claim) {
    subsidyReminders(ctx);
    return;
  }
  if (d.month === b.advanceDate[0] && d.day === b.advanceDate[1] && claim.advancePaid === 0) {
    const amt = subsidyAmount(ctx, claim.parcels, claim.year, true);
    const adv = Math.round(amt.total * b.advanceShare * 100) / 100;
    if (adv > 0) {
      claim.advancePaid = adv;
      addCash(ctx, adv, 'subsidy', `Zaliczka dopłat obszarowych ${claim.year}`);
      log(ctx, `ARiMR wypłaciła zaliczkę dopłat: ${fmtMoney(adv)}.`, 'good');
    }
  }
  if (d.month === b.finalDate[0] && d.day === b.finalDate[1] && !claim.finalPaid) {
    claim.finalPaid = true;
    const amt = subsidyAmount(ctx, claim.parcels, claim.year, true);
    const all = subsidyAmount(ctx, claim.parcels, claim.year, false);
    const rest = Math.round((amt.total - claim.advancePaid) * 100) / 100;
    if (rest > 0) addCash(ctx, rest, 'subsidy', `Dopłaty obszarowe ${claim.year} – płatność końcowa`);
    else if (rest < 0) addCash(ctx, rest, 'subsidy', `Zwrot nienależnej zaliczki dopłat ${claim.year}`);
    const cut = all.ha - amt.ha;
    log(
      ctx,
      `Dopłaty ${claim.year}: razem ${fmtMoney(amt.total)}.` +
        (cut > 0.0001
          ? ` Bez dopłaty ${cut.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} ha – działki nieuprawiane albo oddane.`
          : ''),
      cut > 0.0001 ? 'bad' : 'good',
    );
  }
}
