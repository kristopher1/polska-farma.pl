import type { Simulation } from '../core';
import type { Operation } from '../core/content/schema';
import type { DispatchCmd } from '../core/commands';
import { meadowMachineBlocker } from '../core/systems/meadow';
import { rotationFactor } from '../core/systems/agronomy';
import { inWindow, tickToDate } from '../core/time';

const free = <T extends { busyJobId: string | null }>(xs: T[]) => xs.find((x) => !x.busyJobId) ?? xs[0];

/** Domyślny zestaw do zabiegu: wolna maszyna pasująca do stanu działki i wolny, dość mocny ciągnik. */
export function defaultRig(
  sim: Simulation,
  parcelId: string,
  op: Operation,
): { implId: string; trId: string } {
  const c = sim.content;
  const ctx = { state: sim.state, content: c, world: sim.world, events: [] };
  const machines = Object.values(sim.state.machines);
  const implementsFor = machines.filter((m) => c.machine(m.defId).operations.includes(op));
  const tractors = machines.filter((m) => c.machine(m.defId).category === 'tractor');
  // na łące domyślnie maszyna pasująca do stanu (np. TUR do bel okrągłych, prasa zwijająca do mokrej trawy)
  const fitting =
    sim.world.parcel(parcelId).landUse === 'meadow'
      ? implementsFor.filter((m) => !meadowMachineBlocker(ctx, parcelId, op, c.machine(m.defId)))
      : implementsFor;
  const implId = free(fitting)?.id ?? free(implementsFor)?.id ?? '';
  const iDef = implId ? c.machine(sim.state.machines[implId]!.defId) : null;
  const okTractors = tractors.filter((t) => (c.machine(t.defId).powerHp ?? 0) >= (iDef?.requiredHp ?? 0));
  const trId = free(okTractors)?.id ?? free(tractors)?.id ?? '';
  return { implId, trId };
}

/** Uprawy, które można siać teraz (w terminie siewu), od najlepszego przedplonu. */
export function cropsInWindow(sim: Simulation, parcelId?: string) {
  const doy = tickToDate(sim.state.clock.tick).dayOfYear;
  const ctx = { state: sim.state, content: sim.content, world: sim.world, events: [] };
  const list = sim.content.crops.filter(
    (x) => x.id !== 'grass' && inWindow(doy, x.sowWindow[0], x.sowWindow[1]),
  );
  return parcelId
    ? list.sort((a, b) => rotationFactor(ctx, parcelId, b).f - rotationFactor(ctx, parcelId, a).f)
    : list;
}

/** Komenda wysyłki z domyślnym zestawem i kierowcą (praca trafia do kolejki, gdy maszyny są zajęte). */
export function quickDispatchCmd(
  sim: Simulation,
  parcelId: string,
  op: Operation,
  cropId?: string,
): DispatchCmd {
  const { implId, trId } = defaultRig(sim, parcelId, op);
  const iDef = implId ? sim.content.machine(sim.state.machines[implId]!.defId) : null;
  return {
    type: 'DispatchFieldWork',
    parcelId,
    op,
    tractorId: iDef?.selfPropelled ? null : trId || null,
    implementId: implId || null,
    cropId: cropId ?? cropsInWindow(sim, parcelId)[0]?.id ?? null,
    destination: 'store',
    queue: true,
    workerId: null,
  };
}
