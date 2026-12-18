import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/core';
import { migrate } from '../src/core/migrations';
import { SCHEMA_VERSION } from '../src/core/state';
import { annuity, creditLimit, totalDebt } from '../src/core/systems/bank';
import { netWorth } from '../src/core/systems/economy';
import { TICKS_PER_DAY, tickToDate } from '../src/core/time';
import { newSim } from './helpers';

const ctxOf = (sim: Simulation) => ({ state: sim.state, content: sim.content, world: sim.world, events: [] });
const goTo = (sim: Simulation, month: number, day: number) => {
  let guard = 0;
  while (guard++ < 800) {
    const d = tickToDate(sim.state.clock.tick);
    if (d.month === month && d.day === day) return;
    sim.advance(TICKS_PER_DAY);
  }
  throw new Error('nie doszliśmy do daty');
};

describe('kredyty', () => {
  it('rata annuitetowa', () => {
    expect(annuity(12000, 0, 12)).toBe(1000);
    expect(annuity(100000, 0.06, 120)).toBeCloseTo(1110.21, 1);
  });

  it('kredyt: wypłata, limit zdolności, raty do spłaty, majątek netto pomniejszony o dług', () => {
    const sim = newSim(1);
    const limit = creditLimit(ctxOf(sim));
    expect(limit).toBeGreaterThan(10000);
    expect(sim.execute({ type: 'TakeLoan', kind: 'working', amount: limit + 1000, months: 6 }).ok).toBe(
      false,
    );
    expect(sim.execute({ type: 'TakeLoan', kind: 'working', amount: 6000, months: 2 }).ok).toBe(false); // min 3 mies.
    const worth = netWorth(ctxOf(sim)).total;
    const cash = sim.state.cash;
    expect(sim.execute({ type: 'TakeLoan', kind: 'working', amount: 6000, months: 3 }).ok).toBe(true);
    expect(sim.state.cash).toBe(cash + 6000);
    expect(netWorth(ctxOf(sim)).total).toBeCloseTo(worth, -1);
    expect(creditLimit(ctxOf(sim))).toBe(limit - 6000);
    sim.advance(TICKS_PER_DAY * 100);
    expect(sim.state.finance.loans).toHaveLength(0);
    const paid = sim.state.ledger.filter((e) => e.category === 'loan-payment');
    expect(paid).toHaveLength(3);
    const total = -paid.reduce((a, e) => a + e.amount, 0);
    expect(total).toBeGreaterThan(6000);
    expect(total).toBeLessThan(6000 * 1.03);
  });

  it('wcześniejsza spłata z prowizją', () => {
    const sim = newSim(2);
    sim.execute({ type: 'TakeLoan', kind: 'investment', amount: 10000, months: 24 });
    const id = sim.state.finance.loans[0]!.id;
    const cash = sim.state.cash;
    expect(sim.execute({ type: 'RepayLoan', loanId: id }).ok).toBe(true);
    expect(sim.state.cash).toBeCloseTo(cash - 10100, 2);
    expect(totalDebt(ctxOf(sim))).toBe(0);
  });

  it('debet: odsetki karne 1. dnia miesiąca', () => {
    const sim = newSim(3);
    goTo(sim, 3, 20);
    sim.state.cash = -10000;
    goTo(sim, 4, 2);
    const pen = sim.state.ledger.filter((e) => e.note === 'Odsetki karne od debetu');
    expect(pen).toHaveLength(1);
    expect(pen[0]!.amount).toBeCloseTo(-125, 0);
  });
});

describe('dopłaty obszarowe', () => {
  it('poniżej 1 ha i poza naborem – odmowa', () => {
    const sim = newSim(4);
    expect(sim.execute({ type: 'ApplySubsidy' }).ok).toBe(false); // 1 III – przed naborem
    goTo(sim, 3, 20);
    const r = sim.execute({ type: 'ApplySubsidy' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/od 1 ha/);
  });

  it('wniosek, zaliczka 16 X i reszta 1 XII; działka bez zabiegu bez dopłaty; ekoschemat za obornik', () => {
    const sim = newSim(5);
    const st = sim.state;
    st.parcels['T.300']!.owner = 'player'; // 0,8 ha – razem > 1 ha
    goTo(sim, 4, 1);
    expect(sim.execute({ type: 'ApplySubsidy' }).ok).toBe(true);
    expect(sim.execute({ type: 'ApplySubsidy' }).ok).toBe(false);
    const year = tickToDate(st.clock.tick).year;
    // aktywne: 227 i 300 (300 z obornikiem); 234 i 240 bez zabiegu
    st.parcels['T.227']!.activeYear = year;
    st.parcels['T.300']!.activeYear = year;
    st.parcels['T.300']!.ecoYear = year;
    const b = sim.content.balance.subsidies;
    const ha = sim.world.parcel('T.227').areaHa + sim.world.parcel('T.300').areaHa;
    const expected =
      ha * b.basicPerHa + ha * b.redistributivePerHa + sim.world.parcel('T.300').areaHa * b.ecoManurePerHa;
    goTo(sim, 10, 17);
    const adv = st.ledger.filter((e) => e.category === 'subsidy');
    expect(adv).toHaveLength(1);
    expect(adv[0]!.amount).toBeCloseTo(expected * b.advanceShare, 1);
    goTo(sim, 12, 2);
    const all = st.ledger.filter((e) => e.category === 'subsidy').reduce((a, e) => a + e.amount, 0);
    expect(all).toBeCloseTo(expected, 1);
    expect(st.finance.claims[0]!.finalPaid).toBe(true);
  });

  it('zabieg na działce oznacza ją jako uprawianą w danym roku', () => {
    const sim = newSim(6);
    const tr = Object.values(sim.state.machines).find((m) => m.defId === 'ursus-c330')!.id;
    const pl = Object.values(sim.state.machines).find(
      (m) => sim.content.machine(m.defId).category === 'plough',
    )!.id;
    sim.execute({
      type: 'DispatchFieldWork',
      parcelId: 'T.240',
      op: 'plough',
      tractorId: tr,
      implementId: pl,
    });
    sim.advance(TICKS_PER_DAY * 2);
    expect(sim.state.parcels['T.240']!.activeYear).toBe(tickToDate(sim.state.clock.tick).year);
  });
});

describe('migracja v7 → v8', () => {
  it('stary zapis: bez kredytów i wniosków', () => {
    const sim = newSim(7);
    const v7 = JSON.parse(JSON.stringify(sim.state));
    v7.schemaVersion = 7;
    delete v7.finance;
    const s = migrate(v7, sim.content, sim.world);
    expect(s.schemaVersion).toBe(SCHEMA_VERSION);
    expect(s.finance).toEqual({ loans: [], claims: [] });
    new Simulation(s, sim.content, sim.world).advance(TICKS_PER_DAY * 3);
  });
});
