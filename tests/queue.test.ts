import { describe, expect, it } from 'vitest';
import { machineByDef, newSim, runJobs } from './helpers';

describe('kolejka zadań', () => {
  const setup = () => {
    const sim = newSim(8);
    const t = machineByDef(sim, 'ursus-c330');
    const plough = machineByDef(sim, 'plough-2');
    const go = (parcelId: string, queue = true) =>
      sim.execute({
        type: 'DispatchFieldWork',
        parcelId,
        op: 'plough',
        tractorId: t,
        implementId: plough,
        queue,
      });
    return { sim, t, plough, go };
  };

  it('bez kolejki zajęta maszyna odmawia, z kolejką zadanie startuje po poprzednim', () => {
    const { sim, t, go } = setup();
    expect(go('T.234').ok).toBe(true);
    expect(go('T.240', false).ok).toBe(false);
    expect(go('T.240').ok).toBe(true);
    const [a, b] = sim.state.jobs;
    expect(b!.start).toBe(a!.end);
    expect(sim.state.machines[t]!.busyJobId).toBe(b!.id);
    // po pierwszym zadaniu maszyna nadal zarezerwowana przez drugie
    sim.advance(a!.end - sim.state.clock.tick + 1);
    expect(sim.state.parcels['T.234']!.surface).toBe('ploughed');
    expect(sim.state.machines[t]!.busyJobId).toBe(b!.id);
    runJobs(sim);
    expect(sim.state.parcels['T.240']!.surface).toBe('ploughed');
    expect(sim.state.machines[t]!.busyJobId).toBeNull();
  });

  it('anulowanie: najpierw późniejsze; rezerwacja wraca do poprzedniego zadania', () => {
    const { sim, t, go } = setup();
    go('T.234');
    go('T.240');
    const [a, b] = sim.state.jobs;
    expect(sim.execute({ type: 'CancelJob', jobId: a!.id }).ok).toBe(false);
    expect(sim.execute({ type: 'CancelJob', jobId: b!.id }).ok).toBe(true);
    expect(sim.state.machines[t]!.busyJobId).toBe(a!.id);
    expect(sim.state.parcels['T.240']!.busyJobId).toBeNull();
  });

  it('zadanie z kolejki przetrwa zapis i odczyt', () => {
    const { sim, go } = setup();
    go('T.234');
    go('T.240');
    const copy = JSON.parse(JSON.stringify(sim.state));
    expect(copy.jobs[1].start).toBe(copy.jobs[0].end);
  });
});
