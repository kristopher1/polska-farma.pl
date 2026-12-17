import { describe, expect, it } from 'vitest';
import { loadBundledContent } from '../src/core/content/data';
import { Simulation } from '../src/core';
import { migrate } from '../src/core/migrations';
import { newGame } from '../src/core/newGame';
import { SCHEMA_VERSION } from '../src/core/state';
import { sellPrice } from '../src/core/systems/market';
import { indexWorld } from '../src/core/world';
import { newSim, testWorld } from './helpers';

const make = (difficulty: 'easy' | 'normal' | 'hard', tutorial = false) => {
  const content = loadBundledContent();
  const world = indexWorld(testWorld());
  const state = newGame(content, world, {
    farmName: 'T',
    mode: 'normal',
    tractorId: 'ursus-c330',
    seed: 4,
    difficulty,
    tutorial,
  });
  return new Simulation(state, content, world);
};
const ctxOf = (sim: Simulation) => ({ state: sim.state, content: sim.content, world: sim.world, events: [] });

describe('poziomy trudności', () => {
  it('gotówka startowa i ceny skupu zależą od poziomu', () => {
    const e = make('easy'),
      n = make('normal'),
      h = make('hard');
    expect(e.state.cash).toBeGreaterThan(n.state.cash);
    expect(h.state.cash).toBeLessThan(n.state.cash);
    expect(sellPrice(ctxOf(e), 'wheat')).toBeGreaterThan(sellPrice(ctxOf(n), 'wheat'));
    expect(sellPrice(ctxOf(h), 'wheat')).toBeLessThan(sellPrice(ctxOf(n), 'wheat'));
  });
});

describe('samouczek', () => {
  it('nowa gra z samouczkiem zaczyna od kroku 0, krok zapisuje się w stanie', () => {
    const sim = make('normal', true);
    expect(sim.state.tutorial).toBe(0);
    sim.execute({ type: 'SetTutorial', step: 3 });
    expect(JSON.parse(JSON.stringify(sim.state)).tutorial).toBe(3);
    sim.execute({ type: 'SetTutorial', step: null });
    expect(sim.state.tutorial).toBeNull();
  });
});

describe('migracja v2 → v3', () => {
  it('stary zapis: poziom normalny, bez samouczka', () => {
    const sim = newSim(1);
    const v2 = JSON.parse(JSON.stringify(sim.state));
    v2.schemaVersion = 2;
    delete v2.meta.difficulty;
    delete v2.tutorial;
    const s = migrate(v2, sim.content, sim.world);
    expect(s.schemaVersion).toBe(SCHEMA_VERSION);
    expect(s.meta.difficulty).toBe('normal');
    expect(s.tutorial).toBeNull();
  });
});
