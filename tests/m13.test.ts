import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/core';
import { migrate } from '../src/core/migrations';
import { SCHEMA_VERSION } from '../src/core/state';
import { findFreeSpot } from '../src/core/systems/buildings';
import { buyPrice, sellPrice } from '../src/core/systems/market';
import { freePoints, level, perk, xpForLevel } from '../src/core/systems/skills';
import { TICKS_PER_DAY } from '../src/core/time';
import { newSim, runJobs } from './helpers';

const ctxOf = (sim: Simulation) => ({ state: sim.state, content: sim.content, world: sim.world, events: [] });

function build(sim: Simulation, defId: string): string {
  const spot = findFreeSpot(ctxOf(sim), defId, 0) ?? findFreeSpot(ctxOf(sim), defId, 1);
  const r = sim.execute({ type: 'PlaceBuilding', defId, ...spot!, rot: spot ? 0 : 1 });
  if (!r.ok) throw new Error(r.error);
  runJobs(sim, 144 * 30);
  return sim.state.buildings.find((b) => b.defId === defId)!.id;
}

describe('przetwórstwo', () => {
  it('śrutownik: zboże → mieszanka paszowa, do przerobowej dziennej', () => {
    const sim = newSim(1);
    sim.state.cash = 1e5;
    build(sim, 'feed-mill');
    sim.state.inventory.barley = 5;
    const mix = sim.state.inventory['feed-mix'] ?? 0;
    sim.advance(TICKS_PER_DAY);
    expect(sim.state.inventory.barley).toBeCloseTo(2, 3);
    expect((sim.state.inventory['feed-mix'] ?? 0) - mix).toBeCloseTo(3000, 0);
    expect(sim.state.ledger.some((e) => e.category === 'processing')).toBe(true);
  });

  it('tłocznia: rzepak → olej + makuch; wstrzymana nie pracuje', () => {
    const sim = newSim(2);
    sim.state.cash = 1e5;
    const id = build(sim, 'oil-press');
    sim.state.inventory.rapeseed = 2;
    sim.execute({ type: 'SetProcessor', buildingId: id, paused: true });
    sim.advance(TICKS_PER_DAY);
    expect(sim.state.inventory.rapeseed).toBe(2);
    sim.execute({ type: 'SetProcessor', buildingId: id, paused: false });
    sim.advance(TICKS_PER_DAY);
    expect(sim.state.inventory.rapeseed).toBeCloseTo(1, 3);
    expect(sim.state.inventory['rapeseed-oil']).toBeCloseTo(320, 1);
    expect(sim.state.inventory['rapeseed-cake']).toBeCloseTo(650, 1);
    // przerób się opłaca po cenach bazowych
    const value =
      320 * sellPrice(ctxOf(sim), 'rapeseed-oil') + 650 * sellPrice(ctxOf(sim), 'rapeseed-cake') - 150;
    expect(value).toBeGreaterThan(sellPrice(ctxOf(sim), 'rapeseed'));
  });

  it('serowarnia zatrzymuje mleko z odbioru i robi ser; sklep sprzedaje z narzutem', () => {
    const sim = newSim(3);
    sim.state.cash = 1e6;
    build(sim, 'cowshed');
    build(sim, 'cheese-dairy');
    sim.execute({ type: 'BuyAnimals', animalId: 'cows', count: 10 });
    sim.state.inventory.hay = 50;
    sim.state.inventory['feed-mix'] = 5000;
    sim.advance(TICKS_PER_DAY * 6);
    expect(sim.state.inventory.cheese ?? 0).toBeGreaterThan(5);
    // sklep
    sim.execute({
      type: 'DemolishBuilding',
      buildingId: sim.state.buildings.find((b) => b.defId === 'cowshed')!.id,
    });
    build(sim, 'farm-shop');
    const cheese = sim.state.inventory.cheese!;
    const n = sim.state.ledger.length;
    sim.advance(TICKS_PER_DAY);
    const shop = sim.state.ledger.slice(n).filter((e) => e.category === 'shop');
    expect(shop.length).toBe(1);
    expect(sim.state.inventory.cheese ?? 0).toBeLessThan(cheese);
  });
});

describe('drzewko rozwoju', () => {
  it('XP za prace i sprzedaż, poziomy i punkty', () => {
    const sim = newSim(4);
    const ctx = ctxOf(sim);
    expect(level(ctx)).toBe(0);
    sim.state.inventory.wheat = 10;
    sim.execute({ type: 'SellCommodity', commodity: 'wheat', amount: 10 });
    expect(sim.state.skills.xp).toBeGreaterThan(20);
    sim.state.skills.xp = xpForLevel(ctx, 2);
    expect(level(ctx)).toBe(2);
    expect(freePoints(ctx)).toBe(2);
    sim.advance(TICKS_PER_DAY);
    expect(sim.state.log.some((l) => l.text.startsWith('Awans'))).toBe(true);
  });

  it('umiejętności wymagają poprzedniego stopnia i punktów; efekty działają', () => {
    const sim = newSim(5);
    const ctx = ctxOf(sim);
    sim.state.skills.xp = xpForLevel(ctx, 2);
    expect(sim.execute({ type: 'LearnPerk', perkId: 'trade-2' }).ok).toBe(false);
    const sp = sellPrice(ctx, 'wheat');
    const bp = buyPrice(ctx, 'fertilizer');
    expect(sim.execute({ type: 'LearnPerk', perkId: 'trade-1' }).ok).toBe(true);
    expect(sim.execute({ type: 'LearnPerk', perkId: 'trade-2' }).ok).toBe(true);
    expect(sim.execute({ type: 'LearnPerk', perkId: 'agro-1' }).ok).toBe(false); // brak punktów
    expect(perk(ctx, 'sellPrice')).toBeCloseTo(0.02, 6);
    expect(sellPrice(ctx, 'wheat')).toBeCloseTo(sp * 1.02, 1);
    expect(buyPrice(ctx, 'fertilizer')).toBeCloseTo(bp * 0.95, 1);
  });
});

describe('migracja v9 → v10', () => {
  it('stary zapis dostaje pusty stan rozwoju', () => {
    const sim = newSim(6);
    const v9 = JSON.parse(JSON.stringify(sim.state));
    v9.schemaVersion = 9;
    delete v9.skills;
    const s = migrate(v9, sim.content, sim.world);
    expect(s.schemaVersion).toBe(SCHEMA_VERSION);
    expect(s.skills).toEqual({ xp: 0, perks: [] });
    new Simulation(s, sim.content, sim.world).advance(TICKS_PER_DAY);
  });
});
