import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/core';
import { previewFieldWork } from '../src/core/commands';
import { migrate } from '../src/core/migrations';
import { SCHEMA_VERSION, type Worker } from '../src/core/state';
import { laborFactor } from '../src/core/systems/animals';
import { findFreeSpot } from '../src/core/systems/buildings';
import { busyUntil, OWNER_ID } from '../src/core/systems/workers';
import { TICKS_PER_DAY, tickToDate } from '../src/core/time';
import { giveMachine, machineByDef, newSim, runJobs } from './helpers';

const ctxOf = (sim: Simulation) => ({ state: sim.state, content: sim.content, world: sim.world, events: [] });

/** Wstawia kandydata o zadanych cechach na rynek pracy (testy nie zależą od losowania). */
function candidate(sim: Simulation, over: Partial<Worker>): string {
  const w: Worker = {
    id: `w${sim.state.nextId++}`,
    name: 'Jan Testowy',
    role: 'driver',
    skill: 1,
    care: 1,
    contract: 'permanent',
    wage: 4000,
    days: 0,
    hiredTick: null,
    untilTick: null,
    ...over,
  };
  sim.state.workers.candidates.push(w);
  return w.id;
}

const ploughCmd = (sim: Simulation, parcelId: string, tractorId: string, plough: string) => ({
  type: 'DispatchFieldWork' as const,
  parcelId,
  op: 'plough' as const,
  tractorId,
  implementId: plough,
  queue: true,
});

describe('kierowcy', () => {
  it('nowa gra: kandydaci na rynku pracy, jedyny kierowca to gospodarz', () => {
    const sim = newSim(1);
    expect(sim.state.workers.candidates.length).toBe(sim.content.balance.workers.candidates);
    expect(sim.state.workers.staff).toHaveLength(0);
  });

  it('bez pracowników drugi zestaw czeka, aż gospodarz wróci z pola', () => {
    const sim = newSim(2);
    const t1 = machineByDef(sim, 'ursus-c330');
    const t2 = giveMachine(sim, 'ursus-c360');
    const p1 = machineByDef(sim, 'plough-2');
    const p2 = giveMachine(sim, 'plough-2');
    expect(sim.execute(ploughCmd(sim, 'T.227', t1, p1)).ok).toBe(true);
    const first = sim.state.jobs[0]!;
    // bez kolejki: odmowa
    expect(sim.execute({ ...ploughCmd(sim, 'T.234', t2, p2), queue: false }).ok).toBe(false);
    expect(sim.execute(ploughCmd(sim, 'T.234', t2, p2)).ok).toBe(true);
    const second = sim.state.jobs[1]!;
    expect(second.start).toBe(first.end);
    expect(second.data.kind === 'field' && second.data.workerId).toBe(OWNER_ID);
  });

  it('zatrudniony kierowca prowadzi drugi zestaw od razu; szybszy kończy wcześniej', () => {
    const sim = newSim(3);
    sim.state.cash = 1e5;
    const id = candidate(sim, { skill: 1.25 });
    expect(sim.execute({ type: 'HireWorker', candidateId: id }).ok).toBe(true);
    const t1 = machineByDef(sim, 'ursus-c330');
    const t2 = giveMachine(sim, 'ursus-c330');
    const p1 = machineByDef(sim, 'plough-2');
    const p2 = giveMachine(sim, 'plough-2');
    // wskazany gospodarz vs pracownik – ten sam zestaw i działka, różny czas pracy
    const own = previewFieldWork(ctxOf(sim), { ...ploughCmd(sim, 'T.227', t1, p1), workerId: OWNER_ID });
    const hired = previewFieldWork(ctxOf(sim), { ...ploughCmd(sim, 'T.227', t1, p1), workerId: id });
    if (!own.ok || !hired.ok) throw new Error('podgląd');
    expect(hired.plan.workH).toBeCloseTo(own.plan.workH / 1.25, 5);
    sim.execute({ ...ploughCmd(sim, 'T.227', t1, p1), workerId: OWNER_ID });
    expect(sim.execute(ploughCmd(sim, 'T.234', t2, p2)).ok).toBe(true);
    const j2 = sim.state.jobs[1]!;
    expect(j2.start).toBe(sim.state.clock.tick);
    expect(j2.data.kind === 'field' && j2.data.workerId).toBe(id);
    expect(busyUntil(ctxOf(sim), id)).toBe(j2.end);
  });

  it('zwolnienie zablokowane w trakcie pracy; odprawa przy umowie stałej', () => {
    const sim = newSim(4);
    sim.state.cash = 1e5;
    const id = candidate(sim, { wage: 4000 });
    sim.execute({ type: 'HireWorker', candidateId: id });
    sim.execute({
      ...ploughCmd(sim, 'T.227', machineByDef(sim, 'ursus-c330'), machineByDef(sim, 'plough-2')),
      workerId: id,
    });
    expect(sim.execute({ type: 'FireWorker', workerId: id }).ok).toBe(false);
    runJobs(sim);
    const cash = sim.state.cash;
    expect(sim.execute({ type: 'FireWorker', workerId: id }).ok).toBe(true);
    expect(sim.state.cash).toBe(cash - 2000);
    expect(sim.state.workers.staff).toHaveLength(0);
  });
});

describe('umowy i pensje', () => {
  it('umowa sezonowa: płatna z góry, wygasa po terminie', () => {
    const sim = newSim(5);
    sim.state.cash = 1e5;
    const id = candidate(sim, { contract: 'seasonal', wage: 200, days: 14 });
    const cash = sim.state.cash;
    sim.execute({ type: 'HireWorker', candidateId: id });
    expect(sim.state.cash).toBe(cash - 200 * 14);
    sim.advance(TICKS_PER_DAY * 13);
    expect(sim.state.workers.staff).toHaveLength(1);
    sim.advance(TICKS_PER_DAY * 2);
    expect(sim.state.workers.staff).toHaveLength(0);
  });

  it('pensja stała pobierana 1. dnia miesiąca', () => {
    const sim = newSim(6);
    sim.state.cash = 1e5;
    sim.execute({ type: 'HireWorker', candidateId: candidate(sim, { wage: 4500 }) });
    while (tickToDate(sim.state.clock.tick).day !== 2) sim.advance(TICKS_PER_DAY);
    const n = sim.state.ledger.length;
    sim.advance(TICKS_PER_DAY * 31);
    const w = sim.state.ledger.slice(n).filter((e) => e.category === 'wages');
    expect(w).toHaveLength(1);
    expect(w[0]!.amount).toBe(-4500);
  });
});

describe('obsługa zwierząt', () => {
  it('12 krów przerasta gospodarza; oborowy uzupełnia braki', () => {
    const sim = newSim(7);
    sim.state.cash = 1e6;
    const spot = findFreeSpot(ctxOf(sim), 'cowshed', 0)!;
    sim.execute({ type: 'PlaceBuilding', defId: 'cowshed', ...spot, rot: 0 });
    runJobs(sim, 144 * 60);
    sim.execute({ type: 'BuyAnimals', animalId: 'cows', count: 12 });
    expect(laborFactor(ctxOf(sim))).toBeLessThan(1);
    sim.execute({ type: 'HireWorker', candidateId: candidate(sim, { role: 'animals' }) });
    expect(laborFactor(ctxOf(sim))).toBe(1);
  });
});

describe('migracja v6 → v7', () => {
  it('stary zapis: brak pracowników, kandydaci przy następnej dobie', () => {
    const sim = newSim(8);
    const v6 = JSON.parse(JSON.stringify(sim.state));
    v6.schemaVersion = 6;
    delete v6.workers;
    const s = migrate(v6, sim.content, sim.world);
    expect(s.schemaVersion).toBe(SCHEMA_VERSION);
    const sim2 = new Simulation(s, sim.content, sim.world);
    sim2.advance(TICKS_PER_DAY);
    expect(sim2.state.workers.candidates.length).toBeGreaterThan(0);
  });
});
