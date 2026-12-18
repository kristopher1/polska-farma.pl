import { describe, expect, it } from 'vitest';
import { repairCost } from '../src/core/commands';
import { giveMachine, newSim } from './helpers';

describe('koszt naprawy maszyn', () => {
  const sim = newSim();
  const ctx = { state: sim.state, content: sim.content, world: sim.world, events: [] };

  it('pełna naprawa nigdy nie przekracza połowy ceny nowej maszyny', () => {
    for (const def of sim.content.machines) {
      const id = giveMachine(sim, def.id);
      sim.state.machines[id]!.condition = 0;
      expect(repairCost(ctx, id), def.id).toBeLessThanOrEqual(def.price * 0.5 + 1);
    }
  });

  it('tania brona: naprawa tańsza od nowej', () => {
    const id = giveMachine(sim, 'harrow-28');
    sim.state.machines[id]!.condition = 40;
    expect(repairCost(ctx, id)).toBeLessThan(sim.content.machine('harrow-28').price);
  });
});
