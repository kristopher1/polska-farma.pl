import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/core';
import { migrate } from '../src/core/migrations';
import { SCHEMA_VERSION } from '../src/core/state';
import {
  capacity,
  findFreeSpot,
  machineSlots,
  machinesUnderRoof,
  placementBlocker,
  stored,
} from '../src/core/systems/buildings';
import { TICKS_PER_DAY, tickToDate } from '../src/core/time';
import { indexWorld, type World } from '../src/core/world';
import { giveMachine, machineByDef, newSim, runJobs, testWorld } from './helpers';

const ctxOf = (sim: Simulation) => ({ state: sim.state, content: sim.content, world: sim.world, events: [] });

describe('plac siedliska', () => {
  it('plac wycięty z pola działki z domem; reszta pola mniejsza o plac', () => {
    const raw = testWorld();
    const w = indexWorld(raw);
    const y = w.world.farmyard!;
    expect(y).toBeTruthy();
    const field = w.parcel('T.227');
    const orig = raw.parcels.find((p) => p.id === 'T.227')!;
    expect(field.registryAreaHa).toBe(orig.areaHa);
    expect(field.areaHa + y.areaHa).toBeCloseTo(orig.areaHa, 3);
    expect(field.lengthM).toBeCloseTo(orig.lengthM - y.cols * y.cellM, 0);
    expect(y.buildable.filter(Boolean).length).toBeGreaterThan(100);
    // indeksowanie jest idempotentne
    expect(indexWorld(w.world).parcel('T.227').areaHa).toBe(field.areaHa);
  });

  it('prawdziwe Dworzyska: plac na wschodnim końcu 227, pole ok. 0,5 ha', () => {
    const raw = JSON.parse(readFileSync('public/worlds/dworzyska.json', 'utf8')) as World;
    const w = indexWorld(raw);
    const y = w.world.farmyard!;
    const p = w.parcel(raw.startParcels[0]!);
    expect(p.registryAreaHa).toBeCloseTo(0.6039, 4);
    expect(p.areaHa).toBeGreaterThan(0.45);
    expect(p.areaHa).toBeLessThan(0.55);
    expect(y.cols * y.cellM).toBeGreaterThanOrEqual(60);
    expect(y.startFootprint.w).toBeGreaterThan(3);
  });

  it('nowa gra: dom z budynkiem gospodarczym i zbiornik ON na placu', () => {
    const sim = newSim(1);
    const ids = sim.state.buildings.map((b) => b.defId).sort();
    expect(ids).toEqual(['fuel-tank', 'start-house']);
    expect(capacity(ctxOf(sim), 'fuel')).toBe(2000);
    expect(capacity(ctxOf(sim), 'grain')).toBe(25);
    expect(machineSlots(ctxOf(sim))).toBe(4);
  });
});

describe('budowa', () => {
  it('stawianie: kolizje i granice, koszt, budowa w kolejce, potem pojemność', () => {
    const sim = newSim(2);
    sim.state.cash = 500000;
    const ctx = ctxOf(sim);
    const house = sim.state.buildings.find((b) => b.defId === 'start-house')!;
    expect(placementBlocker(ctx, 'silo', house.c, house.r, 0)).toMatch(/zajmuje/);
    expect(placementBlocker(ctx, 'silo', -1, 0, 0)).toMatch(/poza plac/);
    const spot = findFreeSpot(ctx, 'grain-store')!;
    expect(spot).toBeTruthy();
    const cash = sim.state.cash;
    expect(sim.execute({ type: 'PlaceBuilding', defId: 'grain-store', ...spot, rot: 0 }).ok).toBe(true);
    expect(sim.state.cash).toBe(cash - sim.content.building('grain-store').price);
    // w trakcie budowy nie ma jeszcze pojemności, a miejsce jest zajęte
    expect(capacity(ctxOf(sim), 'grain')).toBe(25);
    expect(placementBlocker(ctxOf(sim), 'silo', spot.c, spot.r, 0)).toMatch(/zajmuje/);
    runJobs(sim, 144 * 40);
    expect(sim.state.buildings.find((b) => b.defId === 'grain-store')!.status).toBe('ready');
    expect(capacity(ctxOf(sim), 'grain')).toBe(175);
  });

  it('przerwanie budowy zwraca część kosztu; domu nie da się rozebrać', () => {
    const sim = newSim(2);
    sim.state.cash = 100000;
    const spot = findFreeSpot(ctxOf(sim), 'barn')!;
    sim.execute({ type: 'PlaceBuilding', defId: 'barn', ...spot, rot: 0 });
    const b = sim.state.buildings.at(-1)!;
    const cash = sim.state.cash;
    expect(sim.execute({ type: 'CancelJob', jobId: b.jobId! }).ok).toBe(true);
    expect(sim.state.cash).toBe(cash + Math.round(52000 * 0.7));
    expect(sim.state.buildings.find((x) => x.id === b.id)).toBeUndefined();
    expect(sim.state.jobs).toHaveLength(0);
    const house = sim.state.buildings.find((x) => x.defId === 'start-house')!;
    expect(sim.execute({ type: 'DemolishBuilding', buildingId: house.id }).ok).toBe(false);
  });

  it('rozbiórka zablokowana, gdy zabrakłoby miejsca na zapasy', () => {
    const sim = newSim(2);
    const tank = sim.state.buildings.find((x) => x.defId === 'fuel-tank')!;
    expect(sim.state.inventory.diesel).toBeGreaterThan(0);
    expect(sim.execute({ type: 'DemolishBuilding', buildingId: tank.id }).ok).toBe(false);
    delete sim.state.inventory.diesel;
    expect(sim.execute({ type: 'DemolishBuilding', buildingId: tank.id }).ok).toBe(true);
    expect(capacity(ctxOf(sim), 'fuel')).toBe(0);
  });
});

describe('pojemność magazynu', () => {
  it('nadwyżka zbioru jedzie prosto do skupu taniej', () => {
    const sim = newSim(3);
    const cap = capacity(ctxOf(sim), 'grain');
    sim.state.inventory.barley = cap - 0.5; // prawie pełny magazyn
    const st = sim.state.parcels['T.227']!;
    st.crop = {
      cropId: 'wheat-spring',
      sownTick: 0,
      gdd: 9999,
      stage: 5,
      sowFactor: 1,
      fertilized: true,
      sprayed: true,
      rainDays: 30,
      growDays: 90,
    };
    st.surface = 'sown';
    const cash = sim.state.cash;
    expect(
      sim.execute({
        type: 'DispatchFieldWork',
        parcelId: 'T.227',
        op: 'harvest',
        tractorId: null,
        implementId: machineByDef(sim, 'bizon-z056'),
      }).ok,
    ).toBe(true);
    runJobs(sim);
    expect(stored(ctxOf(sim), 'grain')).toBeCloseTo(cap, 3);
    expect(sim.state.inventory.wheat).toBeCloseTo(0.5, 3);
    expect(sim.state.ledger.some((e) => e.note.startsWith('Brak miejsca w magazynie'))).toBe(true);
    expect(sim.state.cash).toBeGreaterThan(cash - 1000);
  });
});

describe('maszyny pod dachem i utrzymanie', () => {
  it('maszyny ponad miejsca w garażach niszczeją; pod dachem – nie', () => {
    const sim = newSim(4);
    const extra = ['ursus-c360', 'ursus-912', 'zetor-7211', 'ursus-3512'].map((d) => giveMachine(sim, d));
    const ctx = ctxOf(sim);
    expect(Object.keys(sim.state.machines).length).toBeGreaterThan(machineSlots(ctx));
    const roof = machinesUnderRoof(ctx);
    const before = Object.fromEntries(Object.values(sim.state.machines).map((m) => [m.id, m.condition]));
    sim.advance(TICKS_PER_DAY * 30);
    for (const m of Object.values(sim.state.machines)) {
      if (roof.has(m.id)) expect(m.condition).toBe(before[m.id]);
      else expect(m.condition).toBeLessThan(before[m.id]!);
    }
    // najcenniejsze stoją pod dachem
    expect(roof.has(extra[1]!)).toBe(true);
  });

  it('utrzymanie budynków pobierane 1. dnia miesiąca', () => {
    const sim = newSim(5);
    while (tickToDate(sim.state.clock.tick).day !== 2) sim.advance(TICKS_PER_DAY);
    const n = sim.state.ledger.length;
    sim.advance(TICKS_PER_DAY * 31);
    const m = sim.state.ledger.slice(n).filter((e) => e.category === 'maintenance');
    expect(m).toHaveLength(1);
    expect(m[0]!.amount).toBeCloseTo(-(9000 * 0.01) / 12, 2);
  });
});

describe('migracja v4 → v5', () => {
  it('stary zapis dostaje dom i zbiornik; zapasy ponad pojemność zostają', () => {
    const sim = newSim(6);
    const v4 = JSON.parse(JSON.stringify(sim.state));
    v4.schemaVersion = 4;
    delete v4.buildings;
    v4.inventory.wheat = 80; // więcej niż mieści dom
    const s = migrate(v4, sim.content, sim.world);
    expect(s.schemaVersion).toBe(SCHEMA_VERSION);
    const sim2 = new Simulation(s, sim.content, sim.world);
    expect(sim2.state.buildings.map((b) => b.defId).sort()).toEqual(['fuel-tank', 'start-house']);
    expect(sim2.state.inventory.wheat).toBe(80);
    sim2.advance(TICKS_PER_DAY * 3);
  });
});
