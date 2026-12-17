import { describe, expect, it } from 'vitest';
import type { Simulation } from '../src/core';
import type { Operation } from '../src/core/content/schema';
import { fieldOpBlocker } from '../src/core/commands';
import { migrate } from '../src/core/migrations';
import { TICKS_PER_DAY, inWindow, tickToDate } from '../src/core/time';
import { newSim } from './helpers';

/**
 * Rok gry prowadzony przez prostego „bota rolnika” przez prawdziwe komendy.
 * Co 37 dni: zapis → JSON → migrate → wczytanie i dalsza gra na wczytanym stanie.
 */
const ORDER: Operation[] = ['harvest', 'plough', 'cultivate', 'sow', 'fertilize', 'spray'];

function farmerDay(sim: Simulation) {
  const ctx = { state: sim.state, content: sim.content, world: sim.world, events: [] };
  const s = sim.state;
  const free = (match: (d: ReturnType<typeof sim.content.machine>) => boolean) =>
    Object.values(s.machines).find(
      (m) => !m.busyJobId && m.condition > 10 && match(sim.content.machine(m.defId)),
    );
  for (const [id, st] of Object.entries(s.parcels)) {
    if (st.owner !== 'player' || st.busyJobId || sim.world.parcel(id).landUse !== 'arable') continue;
    const op = ORDER.find((o) => !fieldOpBlocker(ctx, id, o));
    if (!op) continue;
    const impl = free((d) => d.operations.includes(op));
    const tractor = free((d) => d.category === 'tractor');
    if (!impl) continue;
    const doy = tickToDate(s.clock.tick).dayOfYear;
    const crop = sim.content.crops.find(
      (c) => c.id !== 'grass' && inWindow(doy, c.sowWindow[0], c.sowWindow[1]),
    );
    if (op === 'sow' && !crop) continue;
    sim.execute({
      type: 'DispatchFieldWork',
      parcelId: id,
      op,
      tractorId: tractor?.id ?? null,
      implementId: impl.id,
      cropId: crop?.id ?? null,
      destination: 'store',
    } as never);
  }
  // zapasy materiałów i sprzedaż płodów
  for (const [k, min] of [
    ['fertilizer', 200],
    ['spray', 3],
  ] as const)
    if ((s.inventory[k] ?? 0) < min && s.cash > 3000)
      sim.execute({ type: 'OrderMaterials', commodity: k, amount: min });
  for (const c of sim.content.crops) {
    const seed = c.seed;
    if (c.id !== 'grass' && (s.inventory[seed] ?? 0) < 60 && s.cash > 4000)
      sim.execute({ type: 'OrderMaterials', commodity: seed, amount: 100 });
  }
  for (const [k, v] of Object.entries(s.inventory)) {
    const cd = sim.content.commodity(k);
    if (cd.sellable && v > 0) sim.execute({ type: 'SellCommodity', commodity: k, amount: v });
  }
  for (const m of Object.values(s.machines))
    if (m.condition < 30 && !m.busyJobId) sim.execute({ type: 'RepairMachine', machineId: m.id });
}

function invariants(sim: Simulation) {
  const s = sim.state;
  expect(Number.isFinite(s.cash)).toBe(true);
  for (const [k, v] of Object.entries(s.inventory)) expect(v, k).toBeGreaterThanOrEqual(0);
  const jobIds = new Set(s.jobs.map((j) => j.id));
  for (const m of Object.values(s.machines)) if (m.busyJobId) expect(jobIds.has(m.busyJobId)).toBe(true);
  for (const p of Object.values(s.parcels)) if (p.busyJobId) expect(jobIds.has(p.busyJobId)).toBe(true);
  for (const p of Object.values(s.market.prices)) expect(p).toBeGreaterThan(0);
}

describe('rok gry', () => {
  it('bot rolnik przez 365 dni: bez błędów, z plonami i sprzedażą; zapis/odczyt po drodze', () => {
    let sim = newSim(2024);
    for (let day = 1; day <= 365; day++) {
      for (let h = 0; h < 4; h++) {
        farmerDay(sim);
        sim.advance(TICKS_PER_DAY / 4);
      }
      invariants(sim);
      if (day % 37 === 0) {
        const json = JSON.stringify(sim.state);
        const loaded = migrate(JSON.parse(json), sim.content, sim.world);
        expect(JSON.stringify(loaded)).toBe(json);
        sim = new (sim.constructor as typeof Simulation)(loaded, sim.content, sim.world);
      }
    }
    const sales = sim.state.ledger.filter((e) => e.category === 'sale');
    expect(sim.state.log.some((l) => l.text.startsWith('Zebrano'))).toBe(true);
    expect(sales.length).toBeGreaterThan(0);
    expect(sim.state.economy.daily.length).toBe(365);
  }, 60000);
});
