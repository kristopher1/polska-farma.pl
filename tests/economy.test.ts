import { describe, expect, it } from 'vitest';
import { migrate } from '../src/core/migrations';
import { SCHEMA_VERSION } from '../src/core/state';
import { netWorth } from '../src/core/systems/economy';
import { landValue } from '../src/core/systems/land';
import { TICKS_PER_DAY, dateToTick, tickToDate } from '../src/core/time';
import { newSim } from './helpers';

const days = (n: number) => n * TICKS_PER_DAY;
const ctxOf = (sim: ReturnType<typeof newSim>) => ({
  state: sim.state,
  content: sim.content,
  world: sim.world,
  events: [],
});

describe('dzierżawa', () => {
  it('pierwszy rok płatny z góry, kolejne co rok, koniec po żniwach i zwrot do właściciela', () => {
    const sim = newSim(3);
    const st = sim.state.parcels['T.301']!;
    st.forSale = false;
    st.leaseOffer = 900;
    const cash0 = sim.state.cash;
    expect(sim.execute({ type: 'LeaseParcel', parcelId: 'T.301' }).ok).toBe(true);
    expect(sim.state.cash).toBeCloseTo(cash0 - 900);
    expect(st.owner).toBe('player');
    const end = st.lease!.untilTick;
    expect(tickToDate(end)).toMatchObject({ month: 10, day: 1 });
    // dzierżawionej nie da się sprzedać
    expect(sim.execute({ type: 'SellParcel', parcelId: 'T.301' }).ok).toBe(false);
    const rents = () => sim.state.ledger.filter((e) => e.category === 'rent').length;
    sim.advance(days(366));
    expect(rents()).toBe(2);
    sim.advance(end - sim.state.clock.tick + days(1)); // rozliczenie przy zmianie doby
    expect(st.owner).toBe('npc');
    expect(st.lease).toBeUndefined();
    expect(sim.state.log.some((l) => l.text.includes('kończy się dzierżawa'))).toBe(true);
  });

  it('wypowiedzenie dzierżawy oddaje działkę bez zwrotu czynszu', () => {
    const sim = newSim(3);
    sim.state.parcels['T.300']!.forSale = false;
    sim.state.parcels['T.300']!.leaseOffer = 1200;
    sim.execute({ type: 'LeaseParcel', parcelId: 'T.300' });
    const cash = sim.state.cash;
    expect(sim.execute({ type: 'EndLease', parcelId: 'T.300' }).ok).toBe(true);
    expect(sim.state.parcels['T.300']!.owner).toBe('npc');
    expect(sim.state.cash).toBe(cash);
  });
});

describe('przejęcie działki', () => {
  it('przy zakupie i dzierżawie uprawa sąsiada zostaje u niego', () => {
    const sim = newSim(3);
    const st = sim.state.parcels['T.300']!;
    st.forSale = true;
    st.askPrice = 1000;
    st.crop = {
      cropId: 'rapeseed-winter',
      sownTick: 0,
      gdd: 2000,
      stage: 5,
      sowFactor: 1,
      fertilized: true,
      sprayed: true,
      rainDays: 0,
      growDays: 0,
    };
    expect(sim.execute({ type: 'BuyParcel', parcelId: 'T.300' }).ok).toBe(true);
    expect(st.crop).toBeNull();
    expect(st.surface).toBe('stubble');
  });
});

describe('finanse', () => {
  it('podatek rolny w ratach od własnej ziemi i odsetki co miesiąc', () => {
    const sim = newSim(5);
    sim.advance(dateToTick(2, 3, 2, 6) - sim.state.clock.tick); // pełny rok od 1 marca
    const sum = (cat: string) =>
      sim.state.ledger.filter((e) => e.category === cat).reduce((a, e) => a + e.amount, 0);
    // 3 działki startowe ≈ 0,9 ha × 155 zł (raty: V, IX, XI roku 1 i III roku 2)
    const ha = ['T.227', 'T.234', 'T.240'].reduce((a, id) => a + sim.world.parcel(id).areaHa, 0);
    expect(-sum('tax')).toBeCloseTo(ha * 155, 0);
    expect(sim.state.ledger.filter((e) => e.category === 'interest').length).toBe(12);
    expect(sum('interest')).toBeGreaterThan(0);
  });

  it('migawki majątku codziennie; majątek = gotówka + ziemia + maszyny + zapasy', () => {
    const sim = newSim(5);
    sim.advance(days(30));
    const d = sim.state.economy.daily;
    expect(d.length).toBe(30);
    const w = netWorth(ctxOf(sim));
    expect(w.total).toBe(Math.round(w.cash + w.land + w.machines + w.stock));
    expect(w.land).toBeGreaterThan(0);
  });

  it('koniunktura na rynku ziemi zmienia wyceny, ale bez szaleństw', () => {
    const sim = newSim(9);
    const v0 = landValue(ctxOf(sim), 'T.300');
    sim.advance(days(365 * 3));
    const idx = sim.state.economy.landIndex;
    expect(idx).toBeGreaterThan(0.85);
    expect(idx).toBeLessThan(1.45);
    expect(landValue(ctxOf(sim), 'T.300')).not.toBe(v0);
    expect(sim.state.economy.landHistory.length).toBeGreaterThan(100);
  });
});

describe('migracja v1 → v2', () => {
  it('zapis z M2 (v1) dostaje pola rynku ziemi i dzierżaw', () => {
    const sim = newSim(1);
    const v1 = JSON.parse(JSON.stringify(sim.state));
    v1.schemaVersion = 1;
    delete v1.economy;
    for (const p of Object.values(v1.parcels) as Record<string, unknown>[]) delete p.leaseOffer;
    const s = migrate(v1, sim.content, sim.world);
    expect(s.schemaVersion).toBe(SCHEMA_VERSION);
    expect(s.economy.landIndex).toBe(1);
    expect(s.parcels['T.300']!.leaseOffer).toBe(0);
  });
});
