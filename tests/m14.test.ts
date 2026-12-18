import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/core';
import { loadBundledContent } from '../src/core/content/data';
import { migrate } from '../src/core/migrations';
import { newGame } from '../src/core/newGame';
import { villageState } from '../src/core/systems/village';
import { TICKS_PER_DAY } from '../src/core/time';
import { indexWorld, type World } from '../src/core/world';

const LAT = '060605_2.0009';
const raw = JSON.parse(readFileSync('public/worlds/dworzyska.json', 'utf8')) as World;
const content = loadBundledContent();
const world = indexWorld(raw);

describe('świat z dwoma obrębami', () => {
  it('Latyczów dołączony: działki z numerem i obrębem, dojazdy policzone, Dworzyska bez zmian', () => {
    const lat = raw.parcels.filter((p) => p.obreb === LAT);
    expect(lat.length).toBeGreaterThan(1500);
    expect(raw.obreby?.map((o) => o.name).slice(0, 3)).toEqual(['Dworzyska', 'Latyczów', 'Wólka Orłowska']);
    expect(raw.obreby?.length).toBe(9);
    expect(lat[0]!.nr).toMatch(/\(Latyczów\)$/);
    const farmland = lat.filter((p) => p.landUse === 'arable' || p.landUse === 'meadow');
    expect(farmland.length).toBeGreaterThan(1000);
    // dojazd drogami: dalej niż do większości działek Dworzysk, ale skończony
    const routed = farmland.filter((p) => p.route && p.distanceToFarmM > 0);
    expect(routed.length / farmland.length).toBeGreaterThan(0.95);
    // obręb główny: siedlisko i działki startowe w tym samym miejscu (zapisy się nie przesuwają)
    expect(raw.origin).toEqual({ e: 790969, n: 348338 });
    expect(world.parcel('060604_5.0002.227').obreb).toBeUndefined();
  });

  it('nowa gra: działki Latyczowa należą do sąsiadów, część na sprzedaż; 60 dni symulacji w rozsądnym czasie', () => {
    const state = newGame(content, world, {
      farmName: 'Test',
      mode: 'normal',
      tractorId: 'ursus-c330',
      seed: 9,
    });
    const sim = new Simulation(state, content, world);
    const lat = Object.keys(sim.state.parcels).filter((id) => world.parcel(id).obreb === LAT);
    expect(lat.length).toBeGreaterThan(1500);
    const ctx = { state: sim.state, content, world, events: [] };
    const farmers = new Set(lat.map((id) => sim.state.parcels[id]!.npcId).filter(Boolean));
    expect(farmers.size).toBeGreaterThan(1);
    expect(lat.some((id) => sim.state.parcels[id]!.forSale)).toBe(true);
    expect(villageState(ctx).farmers.length).toBeGreaterThan(0);
    const t0 = performance.now();
    sim.advance(TICKS_PER_DAY * 60);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(20000);
  }, 60000);

  it('stary zapis bez Latyczowa: działki dodane przy wczytaniu, bez zmiany losowości gry', () => {
    const state = newGame(content, world, {
      farmName: 'Test',
      mode: 'normal',
      tractorId: 'ursus-c330',
      seed: 10,
    });
    const old = JSON.parse(JSON.stringify(state));
    for (const id of Object.keys(old.parcels)) if (world.parcel(id).obreb === LAT) delete old.parcels[id];
    const rngBefore = JSON.stringify(old.rng);
    const sim = new Simulation(migrate(old, content, world), content, world);
    const lat = Object.keys(sim.state.parcels).filter((id) => world.parcel(id).obreb === LAT);
    expect(lat.length).toBeGreaterThan(1500);
    expect(JSON.stringify(sim.state.rng)).toBe(rngBefore);
    expect(sim.state.log.some((l) => l.text.includes('Latyczów'))).toBe(true);
    expect(lat.every((id) => sim.state.parcels[id]!.owner === 'npc')).toBe(true);
    sim.advance(TICKS_PER_DAY * 2);
  }, 60000);
});
