import { describe, expect, it } from 'vitest';
import { cropsInWindow, quickDispatchCmd } from '../src/ui/dispatchDefaults';
import { newSim, runJobs } from './helpers';
import { TICKS_PER_DAY } from '../src/core/time';

describe('szybka wysyłka z panelu Pola', () => {
  it('domyślny zestaw orze działkę, a druga praca trafia do kolejki', () => {
    const sim = newSim();
    const home = sim.world.world.startParcels[0]!;
    const other = sim.world.world.startParcels[1]!;
    const a = sim.execute(quickDispatchCmd(sim, home, 'plough'));
    expect(a.ok ? '' : a.error).toBe('');
    const b = sim.execute(quickDispatchCmd(sim, other, 'plough'));
    expect(b.ok ? '' : b.error).toBe('');
    const jobs = sim.state.jobs.filter((j) => j.data.kind === 'field');
    expect(jobs).toHaveLength(2);
    expect(jobs[1]!.start).toBeGreaterThanOrEqual(jobs[0]!.end);
    runJobs(sim);
    expect(sim.state.parcels[home]!.surface).toBe('ploughed');
    expect(sim.state.parcels[other]!.surface).toBe('ploughed');
  });

  it('siew bierze uprawę w terminie', () => {
    const sim = newSim();
    expect(quickDispatchCmd(sim, sim.world.world.startParcels[0]!, 'sow').cropId).toBeNull(); // 1 marca
    sim.advance(TICKS_PER_DAY * 15);
    const crops = cropsInWindow(sim);
    expect(crops.length).toBeGreaterThan(0);
    const cmd = quickDispatchCmd(sim, sim.world.world.startParcels[0]!, 'sow');
    expect(crops.map((c) => c.id)).toContain(cmd.cropId);
  });
});

describe('paliwo przy ujemnym saldzie', () => {
  it('paliwo ze zbiornika: wysyłka działa mimo debetu', () => {
    const sim = newSim();
    const home = sim.world.world.startParcels[0]!;
    sim.state.inventory.diesel = 500;
    sim.state.cash = -1000;
    const r = sim.execute(quickDispatchCmd(sim, home, 'plough'));
    expect(r.ok ? '' : r.error).toBe('');
  });

  it('pusty zbiornik i debet: stacja odmawia', () => {
    const sim = newSim();
    const home = sim.world.world.startParcels[0]!;
    sim.state.inventory.diesel = 0;
    sim.state.cash = -1000;
    const r = sim.execute(quickDispatchCmd(sim, home, 'plough'));
    expect(r.ok).toBe(false);
  });
});
