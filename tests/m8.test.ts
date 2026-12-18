import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/core';
import { migrate } from '../src/core/migrations';
import { SCHEMA_VERSION } from '../src/core/state';
import { animalPlaces, dailyNeed, group } from '../src/core/systems/animals';
import { findFreeSpot } from '../src/core/systems/buildings';
import { TICKS_PER_DAY } from '../src/core/time';
import { giveMachine, machineByDef, newSim, runJobs } from './helpers';

const ctxOf = (sim: Simulation) => ({ state: sim.state, content: sim.content, world: sim.world, events: [] });

/** Stawia budynek i czeka do końca budowy. */
function build(sim: Simulation, defId: string): void {
  const spot = findFreeSpot(ctxOf(sim), defId, 0) ?? findFreeSpot(ctxOf(sim), defId, 1)!;
  const rot = findFreeSpot(ctxOf(sim), defId, 0) ? 0 : 1;
  const r = sim.execute({ type: 'PlaceBuilding', defId, ...spot, rot });
  if (!r.ok) throw new Error(r.error);
  runJobs(sim, 144 * 60);
}

describe('zakup i miejsca', () => {
  it('kury mieszczą się w domu (30 miejsc); krowy wymagają obory', () => {
    const sim = newSim(1);
    sim.state.cash = 1e6;
    expect(animalPlaces(ctxOf(sim), 'hens')).toBe(30);
    expect(sim.execute({ type: 'BuyAnimals', animalId: 'hens', count: 31 }).ok).toBe(false);
    expect(sim.execute({ type: 'BuyAnimals', animalId: 'hens', count: 20 }).ok).toBe(true);
    expect(group(ctxOf(sim), 'hens').count).toBe(20);
    const r = sim.execute({ type: 'BuyAnimals', animalId: 'cows', count: 1 });
    expect(r.ok).toBe(false);
    build(sim, 'cowshed');
    expect(sim.execute({ type: 'BuyAnimals', animalId: 'cows', count: 12 }).ok).toBe(true);
    expect(sim.execute({ type: 'BuyAnimals', animalId: 'cows', count: 1 }).ok).toBe(false);
  });
});

describe('żywienie i produkcja', () => {
  it('kury jedzą najtańsze zboże, znoszą jaja, skup odbiera co tydzień', () => {
    const sim = newSim(2);
    sim.state.cash = 1e5;
    sim.execute({ type: 'BuyAnimals', animalId: 'hens', count: 30 });
    sim.state.inventory.rye = 1;
    sim.state.inventory.wheat = 1;
    const before = sim.state.cash;
    sim.advance(TICKS_PER_DAY * 8);
    // żyto tańsze od pszenicy – zjadane najpierw
    expect(sim.state.inventory.rye!).toBeLessThan(1);
    expect(sim.state.inventory.wheat).toBe(1);
    expect(sim.state.ledger.some((e) => e.note.startsWith('Odbiór: Jaja'))).toBe(true);
    expect(sim.state.cash).toBeGreaterThan(before);
    expect(group(ctxOf(sim), 'hens').fed).toBe(1);
  });

  it('zablokowana pasza nie jest skarmiana; głód obniża zdrowie i produkcję', () => {
    const sim = newSim(3);
    sim.state.cash = 1e5;
    sim.execute({ type: 'BuyAnimals', animalId: 'hens', count: 30 });
    sim.state.inventory.wheat = 5;
    expect(sim.execute({ type: 'SetFeedBlocked', commodity: 'wheat', blocked: true }).ok).toBe(true);
    sim.advance(TICKS_PER_DAY * 4);
    expect(sim.state.inventory.wheat).toBe(5);
    const g = group(ctxOf(sim), 'hens');
    expect(g.fed).toBe(0);
    expect(g.health).toBeLessThan(50);
    expect(sim.execute({ type: 'CallVet', animalId: 'hens' }).ok).toBe(true);
    expect(g.health).toBe(sim.content.balance.animals.vetHealth);
  });

  it('krowy: dawka treściwa i objętościowa, mleko odbierane co 2 dni, obornik na płytę', () => {
    const sim = newSim(4);
    sim.state.cash = 1e6;
    build(sim, 'cowshed');
    sim.execute({ type: 'BuyAnimals', animalId: 'cows', count: 4 });
    const need = dailyNeed(ctxOf(sim));
    expect(need.roughage).toBeCloseTo(44, 5);
    sim.state.inventory.barley = 5;
    sim.state.inventory.hay = 5;
    sim.advance(TICKS_PER_DAY * 5);
    expect(sim.state.inventory.hay!).toBeCloseTo(5 - (5 * 44) / 1000, 2);
    expect(sim.state.ledger.filter((e) => e.note.startsWith('Odbiór: Mleko')).length).toBeGreaterThanOrEqual(
      2,
    );
    expect(sim.state.inventory.manure!).toBeCloseTo(5 * 4 * 0.045, 3);
  });

  it('tucz: prosięta rosną do masy ubojowej i sprzedają się wg wagi', () => {
    const sim = newSim(5);
    sim.state.cash = 1e6;
    build(sim, 'piggery');
    sim.execute({ type: 'BuyAnimals', animalId: 'pigs', count: 10 });
    sim.state.inventory['feed-mix'] = 5000;
    const events: string[] = [];
    sim.bus.onAny((e) => events.push(e.type));
    sim.advance(TICKS_PER_DAY * 120);
    const g = group(ctxOf(sim), 'pigs');
    const bt = g.batches![0]!;
    expect(bt.weightKg).toBeGreaterThanOrEqual(115);
    expect(events).toContain('AnimalsReady');
    const cash = sim.state.cash;
    expect(sim.execute({ type: 'SellAnimals', animalId: 'pigs', count: bt.count, batchId: bt.id }).ok).toBe(
      true,
    );
    expect(sim.state.cash - cash).toBeGreaterThan(10 * 115 * 5);
    expect(g.count).toBe(0);
  });
});

describe('obornik na polu', () => {
  it('rozrzucony obornik: uprawa po siewie liczy się jako nawieziona', () => {
    const sim = newSim(6);
    sim.state.cash = 1e6;
    const tr = giveMachine(sim, 'ursus-c360');
    const spreader = giveMachine(sim, 'manure-spreader-t088');
    sim.state.inventory.manure = 30;
    const r = sim.execute({
      type: 'DispatchFieldWork',
      parcelId: 'T.234',
      op: 'manure',
      tractorId: tr,
      implementId: spreader,
    });
    expect(r.ok).toBe(true);
    runJobs(sim);
    expect(sim.state.parcels['T.234']!.manured).toBe(true);
    expect(sim.state.inventory.manure!).toBeLessThan(30);
    for (const op of ['plough', 'sow'] as const) {
      const impl = op === 'plough' ? machineByDef(sim, 'plough-2') : machineByDef(sim, 'seeder-25');
      const rr = sim.execute({
        type: 'DispatchFieldWork',
        parcelId: 'T.234',
        op,
        tractorId: tr,
        implementId: impl,
        cropId: 'wheat-spring',
      });
      if (!rr.ok) throw new Error(rr.error);
      runJobs(sim);
    }
    const st = sim.state.parcels['T.234']!;
    expect(st.crop!.fertilized).toBe(true);
    expect(st.manured).toBe(false);
  });
});

describe('budynki inwentarskie', () => {
  it('nie można rozebrać obory z krowami', () => {
    const sim = newSim(7);
    sim.state.cash = 1e6;
    build(sim, 'cowshed');
    sim.execute({ type: 'BuyAnimals', animalId: 'cows', count: 2 });
    const shed = sim.state.buildings.find((b) => b.defId === 'cowshed')!;
    expect(sim.execute({ type: 'DemolishBuilding', buildingId: shed.id }).ok).toBe(false);
  });
});

describe('migracja v5 → v6', () => {
  it('stary zapis dostaje puste stado', () => {
    const sim = newSim(8);
    const v5 = JSON.parse(JSON.stringify(sim.state));
    v5.schemaVersion = 5;
    delete v5.animals;
    const s = migrate(v5, sim.content, sim.world);
    expect(s.schemaVersion).toBe(SCHEMA_VERSION);
    expect(s.animals.groups).toEqual({});
    new Simulation(s, sim.content, sim.world).advance(TICKS_PER_DAY * 3);
  });
});
