import { describe, expect, it } from 'vitest';
import type { Simulation } from '../src/core';
import { previewFieldWork } from '../src/core/commands';
import { migrate } from '../src/core/migrations';
import { SCHEMA_VERSION } from '../src/core/state';
import { breakdownRate } from '../src/core/systems/breakdowns';
import { capacity } from '../src/core/systems/buildings';
import { forecast } from '../src/core/systems/weather';
import { stationFuelPrice } from '../src/core/systems/market';
import { TICKS_PER_DAY } from '../src/core/time';
import { machineByDef, newSim, runJobs } from './helpers';

const ctxOf = (sim: Simulation) => ({ state: sim.state, content: sim.content, world: sim.world, events: [] });
const plough = (sim: Simulation, parcelId = 'T.227') => ({
  type: 'DispatchFieldWork' as const,
  parcelId,
  op: 'plough' as const,
  tractorId: machineByDef(sim, 'ursus-c330'),
  implementId: Object.values(sim.state.machines).find(
    (m) => sim.content.machine(m.defId).category === 'plough',
  )!.id,
});

describe('paliwo', () => {
  it('praca pobiera ON ze zbiornika, a brakującą część kupuje na stacji drożej', () => {
    const sim = newSim(3);
    const pv = previewFieldWork(ctxOf(sim), plough(sim));
    if (!pv.ok) throw new Error(pv.error);
    const need = pv.plan.fuelL;
    sim.state.inventory.diesel = need / 2;
    const pv2 = previewFieldWork(ctxOf(sim), plough(sim));
    if (!pv2.ok) throw new Error(pv2.error);
    expect(pv2.plan.fuelFromTankL).toBeCloseTo(need / 2, 1);
    expect(pv2.plan.fuelFromStationL).toBeCloseTo(need / 2, 1);
    expect(pv2.plan.fuelCost).toBeCloseTo(pv2.plan.fuelFromStationL * stationFuelPrice(ctxOf(sim)), 1);
    const cash = sim.state.cash;
    expect(sim.execute(plough(sim)).ok).toBe(true);
    expect(sim.state.inventory.diesel ?? 0).toBe(0);
    expect(sim.state.cash).toBeCloseTo(cash - pv2.plan.fuelCost, 1);
  });

  it('pełny zbiornik: bez wydatków na stacji; anulowanie zwraca paliwo do zbiornika', () => {
    const sim = newSim(3);
    const before = sim.state.inventory.diesel!;
    const cash = sim.state.cash;
    expect(sim.execute(plough(sim)).ok).toBe(true);
    expect(sim.state.cash).toBe(cash);
    expect(sim.state.inventory.diesel!).toBeLessThan(before);
    expect(sim.execute({ type: 'CancelJob', jobId: sim.state.jobs[0]!.id }).ok).toBe(true);
    expect(sim.state.inventory.diesel).toBeCloseTo(before, 5);
  });

  it('zamówienie ON nie przekroczy pojemności zbiornika (z dostawami w drodze)', () => {
    const sim = newSim(3);
    const tank = capacity(ctxOf(sim), 'fuel');
    const free = tank - sim.state.inventory.diesel!;
    expect(sim.execute({ type: 'OrderMaterials', commodity: 'diesel', amount: free + 1 }).ok).toBe(false);
    expect(sim.execute({ type: 'OrderMaterials', commodity: 'diesel', amount: free - 100 }).ok).toBe(true);
    expect(sim.execute({ type: 'OrderMaterials', commodity: 'diesel', amount: 200 }).ok).toBe(false);
  });

  it('cena ON zmienia się z dnia na dzień', () => {
    const sim = newSim(3);
    const seen = new Set<number>();
    for (let i = 0; i < 10; i++) {
      sim.advance(TICKS_PER_DAY);
      seen.add(sim.state.market.prices.diesel!);
    }
    expect(seen.size).toBeGreaterThan(5);
  });
});

describe('awarie', () => {
  it('zużyta stara maszyna psuje się częściej niż sprawna', () => {
    const sim = newSim(1);
    const m = sim.state.machines[machineByDef(sim, 'ursus-c330')]!;
    const good = breakdownRate(ctxOf(sim), { ...m, condition: 100, hours: 0 });
    const bad = breakdownRate(ctxOf(sim), { ...m, condition: 20, hours: 8000 });
    expect(bad).toBeGreaterThan(good * 5);
  });

  it('awaria wydłuża pracę, kosztuje i obniża stan; przebieg deterministyczny', () => {
    const run = () => {
      const sim = newSim(11);
      sim.content.balance.breakdown.perHour.old = 50; // awaria pewna
      for (const m of Object.values(sim.state.machines)) m.condition = 60;
      const pv = previewFieldWork(ctxOf(sim), plough(sim));
      if (!pv.ok) throw new Error(pv.error);
      expect(pv.breakdownRisk).toBeGreaterThan(0.99);
      expect(sim.execute(plough(sim)).ok).toBe(true);
      const job = sim.state.jobs[0]!;
      const bd = job.data.kind === 'field' ? job.data.breakdown : undefined;
      expect(bd).toBeDefined();
      const work = job.phases.find((p) => p.type === 'work')!;
      expect(bd!.at).toBeGreaterThanOrEqual(work.start);
      expect(bd!.at).toBeLessThan(work.end);
      const cash = sim.state.cash;
      const events: string[] = [];
      sim.bus.onAny((e) => events.push(e.type));
      runJobs(sim);
      sim.content.balance.breakdown.perHour.old = 0.012;
      expect(events).toContain('MachineBrokeDown');
      expect(sim.state.cash).toBeLessThan(cash);
      expect(sim.state.machines[bd!.machineId]!.condition).toBeLessThan(60);
      expect(sim.state.parcels['T.227']!.surface).toBe('ploughed');
      return { bd, cash: sim.state.cash };
    };
    expect(run()).toEqual(run());
  });

  it('przyspieszenie nie omija awarii', () => {
    const sim = newSim(11);
    sim.content.balance.breakdown.perHour.old = 50;
    sim.execute(plough(sim));
    sim.content.balance.breakdown.perHour.old = 0.012;
    const job = sim.state.jobs[0]!;
    sim.execute({ type: 'SpeedUpJob', jobId: job.id });
    expect(job.data.kind === 'field' && job.data.breakdown?.applied).toBe(true);
    expect(sim.state.jobs).toHaveLength(0);
  });
});

describe('prognoza pogody', () => {
  it('pogoda kolejnego dnia to pierwszy dzień prognozy (prawdziwej kolejki)', () => {
    const sim = newSim(5);
    const days = sim.content.balance.forecastDays;
    expect(sim.state.weatherAhead).toHaveLength(days);
    const tomorrow = sim.state.weatherAhead[0]!;
    expect(tomorrow.dayIndex).toBe(sim.state.weather.dayIndex + 1);
    sim.advance(TICKS_PER_DAY);
    expect(sim.state.weather).toEqual(tomorrow);
    expect(sim.state.weatherAhead).toHaveLength(days);
  });

  it('prognoza na jutro jest trafniejsza niż na tydzień', () => {
    const sim = newSim(8);
    let hit1 = 0,
      hit7 = 0,
      err1 = 0,
      err7 = 0;
    const n = 300;
    for (let i = 0; i < n; i++) {
      const f = forecast(ctxOf(sim));
      const a = sim.state.weatherAhead;
      if (f[0]!.rainPct >= 50 === a[0]!.rain) hit1++;
      if (f[6]!.rainPct >= 50 === a[6]!.rain) hit7++;
      err1 += Math.abs(f[0]!.tempC - a[0]!.tempC);
      err7 += Math.abs(f[6]!.tempC - a[6]!.tempC);
      sim.advance(TICKS_PER_DAY);
    }
    expect(hit1 / n).toBeGreaterThan(0.85);
    expect(hit1).toBeGreaterThan(hit7);
    expect(err1).toBeLessThan(err7);
  });

  it('prognoza nie zużywa RNG gry (podgląd nie zmienia przebiegu)', () => {
    const a = newSim(9),
      b = newSim(9);
    for (let i = 0; i < 20; i++) forecast(ctxOf(a));
    a.advance(TICKS_PER_DAY * 5);
    b.advance(TICKS_PER_DAY * 5);
    expect(a.state).toEqual(b.state);
  });
});

describe('giełda maszyn używanych', () => {
  it('kupno: płatność, dostawa maszyny w stanie z ogłoszenia', () => {
    const sim = newSim(4);
    expect(sim.state.usedMachines.length).toBeGreaterThan(0);
    sim.state.cash = 1e6;
    const l = sim.state.usedMachines[0]!;
    const before = Object.keys(sim.state.machines).length;
    expect(sim.execute({ type: 'BuyUsedMachine', listingId: l.id }).ok).toBe(true);
    expect(sim.state.cash).toBe(1e6 - l.price);
    expect(sim.state.usedMachines.find((x) => x.id === l.id)).toBeUndefined();
    expect(sim.execute({ type: 'BuyUsedMachine', listingId: l.id }).ok).toBe(false);
    runJobs(sim);
    const ms = Object.values(sim.state.machines);
    expect(ms).toHaveLength(before + 1);
    const got = ms[ms.length - 1]!;
    expect(got.defId).toBe(l.defId);
    expect(got.condition).toBe(l.condition);
    expect(got.hours).toBe(l.hours);
    expect(l.price).toBeLessThan(sim.content.machine(l.defId).price);
  });

  it('oferty wygasają i pojawiają się nowe', () => {
    const sim = newSim(4);
    const ids = new Set(sim.state.usedMachines.map((l) => l.id));
    sim.advance(TICKS_PER_DAY * 60);
    expect(sim.state.usedMachines.some((l) => ids.has(l.id))).toBe(false);
    expect(sim.state.usedMachines.length).toBeGreaterThan(0);
    expect(sim.state.usedMachines.length).toBeLessThanOrEqual(sim.content.balance.usedMarket.maxListings);
  });

  it('sprzedaż maszyny: wartość rynkowa, nie w trakcie pracy', () => {
    const sim = newSim(4);
    const tractor = machineByDef(sim, 'ursus-c330');
    sim.execute(plough(sim));
    expect(sim.execute({ type: 'SellMachine', machineId: tractor }).ok).toBe(false);
    runJobs(sim);
    const cash = sim.state.cash;
    expect(sim.execute({ type: 'SellMachine', machineId: tractor }).ok).toBe(true);
    expect(sim.state.machines[tractor]).toBeUndefined();
    expect(sim.state.cash).toBeGreaterThan(cash);
    expect(sim.state.ledger.at(-1)!.category).toBe('machine-sell');
  });
});

describe('migracja v3 → v4', () => {
  it('stary zapis dostaje prognozę po wczytaniu i pustą giełdę', () => {
    const sim = newSim(2);
    const v3 = JSON.parse(JSON.stringify(sim.state));
    v3.schemaVersion = 3;
    delete v3.weatherAhead;
    delete v3.usedMachines;
    const s = migrate(v3, sim.content, sim.world);
    expect(s.schemaVersion).toBe(SCHEMA_VERSION);
    expect(s.usedMachines).toEqual([]);
    const sim2 = new (sim.constructor as typeof Simulation)(s, sim.content, sim.world);
    expect(sim2.state.weatherAhead).toHaveLength(sim.content.balance.forecastDays);
    sim2.advance(TICKS_PER_DAY * 3);
  });
});

describe('giełda – brak arbitrażu', () => {
  it('kupno z giełdy i natychmiastowa odsprzedaż zawsze kosztuje', () => {
    const sim = newSim(6);
    sim.state.cash = 1e7;
    for (let i = 0; i < 40; i++) {
      sim.advance(TICKS_PER_DAY * 5);
      for (const l of [...sim.state.usedMachines]) {
        expect(sim.execute({ type: 'BuyUsedMachine', listingId: l.id }).ok).toBe(true);
        runJobs(sim);
        const id = Object.keys(sim.state.machines).at(-1)!;
        const before = sim.state.cash;
        sim.execute({ type: 'SellMachine', machineId: id });
        expect(sim.state.cash - before).toBeLessThan(l.price);
      }
    }
  });
});
