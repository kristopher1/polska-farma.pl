import { describe, expect, it } from 'vitest';
import type { Simulation } from '../src/core';
import {
  initialPh,
  knownPh,
  parcelPh,
  phFactor,
  rotationFactor,
  soilTestValid,
} from '../src/core/systems/agronomy';
import { yieldPerHa } from '../src/core/systems/crops';
import { TICKS_PER_DAY } from '../src/core/time';
import { giveMachine, machineByDef, newSim, runJobs } from './helpers';

const ctxOf = (sim: Simulation) => ({ state: sim.state, content: sim.content, world: sim.world, events: [] });

describe('odczyn gleby', () => {
  it('pH startowe zależy od klasy gleby, jest stałe dla działki i w rozsądnym zakresie', () => {
    const sim = newSim(1);
    const ctx = ctxOf(sim);
    const ids = Object.keys(sim.state.parcels).slice(0, 200);
    for (const id of ids) {
      const ph = initialPh(ctx, id);
      expect(ph).toBeGreaterThanOrEqual(4.3);
      expect(ph).toBeLessThanOrEqual(7.2);
      expect(initialPh(ctx, id)).toBe(ph);
    }
    expect(newSim(99).state.parcels['T.227']!.ph ?? initialPh(ctx, 'T.227')).toBe(initialPh(ctx, 'T.227'));
  });

  it('za niskie pH obniża plon, w zakresie bez kary', () => {
    const sim = newSim(2);
    const wheat = sim.content.crop('wheat-winter');
    const ctx = ctxOf(sim);
    expect(phFactor(ctx, wheat, 6.5)).toBe(1);
    expect(phFactor(ctx, wheat, 5.0)).toBeCloseTo(0.8, 5);
    expect(phFactor(ctx, wheat, 3)).toBe(sim.content.balance.agronomy.phMinFactor);
    expect(phFactor(ctx, sim.content.crop('rye-winter'), 5.2)).toBe(1); // żyto znosi kwaśne gleby
  });

  it('badanie gleby: płatne, odsłania pH, nie powtarza się w okresie ważności', () => {
    const sim = newSim(3);
    const ctx = ctxOf(sim);
    expect(knownPh(ctx, 'T.227')).toBeNull();
    const cash = sim.state.cash;
    expect(sim.execute({ type: 'SoilTest', parcelIds: ['T.227', 'T.234'] }).ok).toBe(true);
    expect(sim.state.cash).toBe(cash - 2 * sim.content.balance.agronomy.soilTestCost);
    expect(knownPh(ctx, 'T.227')).toBeCloseTo(parcelPh(ctx, 'T.227'), 1);
    expect(soilTestValid(ctx, 'T.227')).toBe(true);
    expect(sim.execute({ type: 'SoilTest', parcelIds: ['T.227'] }).ok).toBe(false);
    expect(sim.execute({ type: 'SoilTest', parcelIds: ['T.300'] }).ok).toBe(false); // nie moja
  });

  it('wapnowanie podnosi pH, nawożenie zakwasza', () => {
    const sim = newSim(4);
    const ctx = ctxOf(sim);
    sim.state.parcels['T.227']!.crop = null;
    sim.state.parcels['T.227']!.surface = 'stubble';
    const before = parcelPh(ctx, 'T.227');
    sim.state.inventory.lime = 10;
    const tr = giveMachine(sim, 'ursus-c360');
    const sp = giveMachine(sim, 'spreader-600');
    const r = sim.execute({
      type: 'DispatchFieldWork',
      parcelId: 'T.227',
      op: 'lime',
      tractorId: tr,
      implementId: sp,
    });
    expect(r.ok).toBe(true);
    runJobs(sim);
    expect(parcelPh(ctx, 'T.227')).toBeCloseTo(Math.min(7.5, before + 0.7), 2);
    expect(sim.state.inventory.lime).toBeLessThan(10);
    // na obsianej działce wapnowanie zablokowane
    sim.state.parcels['T.227']!.surface = 'sown';
    expect(
      sim.execute({
        type: 'DispatchFieldWork',
        parcelId: 'T.227',
        op: 'lime',
        tractorId: tr,
        implementId: sp,
      }).ok,
    ).toBe(false);
    void machineByDef;
  });
});

describe('płodozmian', () => {
  it('zboże po zbożu i ta sama uprawa obniżają plon, zboże po rzepaku podnosi', () => {
    const sim = newSim(5);
    const ctx = ctxOf(sim);
    const st = sim.state.parcels['T.227']!;
    const wheat = sim.content.crop('wheat-winter');
    st.history = [{ cropId: 'wheat-winter', year: 2025 }];
    expect(rotationFactor(ctx, 'T.227', wheat).f).toBe(0.85);
    st.history = [{ cropId: 'rye-winter', year: 2025 }];
    expect(rotationFactor(ctx, 'T.227', wheat).f).toBe(0.92);
    st.history = [{ cropId: 'rapeseed-winter', year: 2025 }];
    expect(rotationFactor(ctx, 'T.227', wheat).f).toBe(1.06);
    st.history = [];
    expect(rotationFactor(ctx, 'T.227', wheat).f).toBe(1);
  });

  it('nowa gra: działki orne mają przedplon z poprzedniego roku', () => {
    const sim = newSim(6);
    expect(sim.state.parcels['T.227']!.history).toHaveLength(1);
  });

  it('zbiór zapisuje historię, a przedplon ustalony przy siewie zmienia plon', () => {
    const sim = newSim(7);
    const ctx = ctxOf(sim);
    const st = sim.state.parcels['T.227']!;
    st.crop = {
      cropId: 'wheat-winter',
      sownTick: 0,
      gdd: 9999,
      stage: 5,
      sowFactor: 1,
      fertilized: true,
      sprayed: true,
      rainDays: 10,
      growDays: 30,
      rotation: 0.85,
    };
    const copy = () => ({ ...ctx, state: { ...sim.state, rng: [...sim.state.rng] as typeof sim.state.rng } });
    const low = yieldPerHa(copy(), 'T.227', st.crop);
    const high = yieldPerHa(copy(), 'T.227', { ...st.crop, rotation: 1.06 });
    expect(high / low).toBeCloseTo(1.06 / 0.85, 5);
    const comb = Object.values(sim.state.machines).find((m) =>
      sim.content.machine(m.defId).operations.includes('harvest'),
    );
    const cid = comb?.id ?? giveMachine(sim, 'bizon-z056');
    const cd = sim.content.machine(sim.state.machines[cid]!.defId);
    const r = sim.execute({
      type: 'DispatchFieldWork',
      parcelId: 'T.227',
      op: 'harvest',
      tractorId: cd.selfPropelled ? null : machineByDef(sim, 'ursus-c330'),
      implementId: cid,
      destination: 'sell',
    });
    expect(r.ok).toBe(true);
    runJobs(sim);
    expect(st.history![0]!.cropId).toBe('wheat-winter');
    sim.advance(TICKS_PER_DAY);
  });
});
