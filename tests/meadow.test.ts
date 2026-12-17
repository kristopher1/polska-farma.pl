import { describe, expect, it } from 'vitest';
import type { Simulation } from '../src/core';
import type { Weather } from '../src/core/state';
import { meadowDaily } from '../src/core/systems/meadow';
import { TICKS_PER_DAY, dateToTick } from '../src/core/time';
import { giveMachine, machineByDef, newSim, runJobs } from './helpers';

const LAKA = 'T.400';

/** Gracz dostaje łąkę i zestaw łąkowy; zegar przesunięty na czerwiec z bujną trawą. */
function meadowSim(round: boolean) {
  const sim = newSim(11);
  sim.state.parcels[LAKA]!.owner = 'player';
  const t = machineByDef(sim, 'ursus-c330');
  const big = giveMachine(sim, 'ursus-c360');
  const ids = {
    t,
    big,
    mower: giveMachine(sim, 'mower-z069'),
    tedder: giveMachine(sim, 'tedder-z211'),
    baler: giveMachine(sim, round ? 'baler-z279' : 'baler-z224'),
    wrapper: giveMachine(sim, 'wrapper-z237'),
    tur: giveMachine(sim, 'loader-tur3'),
    trailer: machineByDef(sim, 'trailer-4t'),
  };
  sim.state.clock.tick = dateToTick(1, 6, 10, 6);
  sim.state.parcels[LAKA]!.meadow = { grassTph: 3, cutsThisYear: 0, swath: null, bales: null };
  sim.state.inventory['wrap-film'] = 5;
  return { sim, ids };
}

function go(sim: Simulation, op: string, tractorId: string | null, implementId: string) {
  const r = sim.execute({ type: 'DispatchFieldWork', parcelId: LAKA, op, tractorId, implementId } as never);
  if (!r.ok) throw new Error(`${op}: ${r.error}`);
  runJobs(sim);
}

/** Dni z wymuszoną pogodą – aktualizacja łąk wywoływana wprost, bez losowania pogody. */
function daysWith(sim: Simulation, n: number, weather: Partial<Weather>) {
  const ctx = { state: sim.state, content: sim.content, world: sim.world, events: [] };
  for (let i = 0; i < n; i++) {
    sim.state.clock.tick += TICKS_PER_DAY;
    sim.state.weather = { ...sim.state.weather, rain: false, kind: 'sunny', tempC: 22, ...weather };
    meadowDaily(ctx);
  }
}
const sunnyDays = (sim: Simulation, n: number) => daysWith(sim, n, {});

describe('łąki', () => {
  it('na łące nie da się orać, a na polu kosić', () => {
    const { sim, ids } = meadowSim(false);
    const plough = machineByDef(sim, 'plough-2');
    const r1 = sim.execute({
      type: 'DispatchFieldWork',
      parcelId: LAKA,
      op: 'plough',
      tractorId: ids.t,
      implementId: plough,
    });
    expect(r1.ok).toBe(false);
    const r2 = sim.execute({
      type: 'DispatchFieldWork',
      parcelId: 'T.227',
      op: 'mow',
      tractorId: ids.t,
      implementId: ids.mower,
    });
    expect(r2.ok).toBe(false);
  });

  it('pełny łańcuch siana w kostkach: kosz → przetrząśnij → zgrab → prasuj → zwieź', () => {
    const { sim, ids } = meadowSim(false);
    go(sim, 'mow', ids.t, ids.mower);
    const md = () => sim.state.parcels[LAKA]!.meadow!;
    expect(md().swath?.stage).toBe('mown');
    expect(md().swath!.tons).toBeCloseTo(3 * 1, 1); // 400 × 25 m = 1 ha
    // mokre siano nie nadaje się na kostki
    go(sim, 'ted', ids.t, ids.tedder);
    go(sim, 'rake', ids.t, ids.tedder);
    sunnyDays(sim, 1);
    const wet = sim.execute({
      type: 'DispatchFieldWork',
      parcelId: LAKA,
      op: 'bale',
      tractorId: ids.t,
      implementId: ids.baler,
    });
    expect(wet.ok).toBe(false);
    sunnyDays(sim, 4);
    expect(md().swath!.moisture).toBeLessThanOrEqual(0.22);
    go(sim, 'bale', ids.t, ids.baler);
    expect(md().bales).toMatchObject({ kind: 'square', commodity: 'hay' });
    expect(md().bales!.count).toBeGreaterThan(100);
    const before = sim.state.inventory['hay'] ?? 0;
    go(sim, 'collect', ids.t, ids.trailer);
    expect(md().bales).toBeNull();
    expect((sim.state.inventory['hay'] ?? 0) - before).toBeGreaterThan(2);
  });

  it('bele sianokiszonki: trzeba owinąć, a zbiera się je TUR-em; folia się zużywa', () => {
    const { sim, ids } = meadowSim(true);
    go(sim, 'mow', ids.t, ids.mower);
    go(sim, 'rake', ids.t, ids.tedder);
    sunnyDays(sim, 2); // podsuszona, ale nie sucha → sianokiszonka
    go(sim, 'bale', ids.big, ids.baler);
    const md = () => sim.state.parcels[LAKA]!.meadow!;
    expect(md().bales).toMatchObject({ kind: 'round', commodity: 'haylage', wrapped: false });
    const r = sim.execute({
      type: 'DispatchFieldWork',
      parcelId: LAKA,
      op: 'collect',
      tractorId: ids.t,
      implementId: ids.tur,
    });
    expect(r.ok).toBe(false);
    go(sim, 'wrap', ids.t, ids.wrapper);
    expect(sim.state.inventory['wrap-film']).toBeLessThan(5);
    const viaTrailer = sim.execute({
      type: 'DispatchFieldWork',
      parcelId: LAKA,
      op: 'collect',
      tractorId: ids.t,
      implementId: ids.trailer,
    });
    expect(viaTrailer.ok).toBe(false);
    go(sim, 'collect', ids.t, ids.tur);
    expect(sim.state.inventory['haylage']).toBeGreaterThan(3);
  });

  it('trawa odrasta po pokosie latem, a zimą nie rośnie', () => {
    const { sim, ids } = meadowSim(false);
    go(sim, 'mow', ids.t, ids.mower);
    sim.state.parcels[LAKA]!.meadow!.swath = null;
    sunnyDays(sim, 30);
    expect(sim.state.parcels[LAKA]!.meadow!.grassTph).toBeGreaterThan(2);
    sim.state.clock.tick = dateToTick(2, 1, 5, 6);
    const g = sim.state.parcels[LAKA]!.meadow!.grassTph;
    daysWith(sim, 10, { tempC: -3 });
    expect(sim.state.parcels[LAKA]!.meadow!.grassTph).toBeLessThanOrEqual(g);
  });
});

describe('łąki – pogoda', () => {
  it('deszcz moczy pokos i obniża jakość', () => {
    const { sim, ids } = meadowSim(false);
    go(sim, 'mow', ids.t, ids.mower);
    const s = () => sim.state.parcels[LAKA]!.meadow!.swath!;
    sunnyDays(sim, 2);
    const dry = s().moisture;
    daysWith(sim, 2, { rain: true, kind: 'rain', tempC: 15 });
    expect(s().moisture).toBeGreaterThan(dry);
    expect(s().quality).toBeLessThan(0.9);
  });
});
