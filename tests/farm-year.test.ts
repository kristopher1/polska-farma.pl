import { describe, expect, it } from 'vitest';
import type { Simulation } from '../src/core';
import type { Operation } from '../src/core/content/schema';
import { fieldOpBlocker } from '../src/core/commands';
import { migrate } from '../src/core/migrations';
import { group, laborFactor } from '../src/core/systems/animals';
import { findFreeSpot } from '../src/core/systems/buildings';
import { netWorth } from '../src/core/systems/economy';
import { TICKS_PER_DAY, inWindow, tickToDate } from '../src/core/time';
import { giveMachine, newSim, runJobs } from './helpers';

/**
 * Rok gospodarstwa z Etapów 2–3: kredyt inwestycyjny, kurnik i chlewnia, oborowy i kierowca,
 * dzierżawa do 1 ha, wniosek o dopłaty, karmienie, sprzedaż tuczników, zapis/odczyt po drodze.
 */
const ORDER: Operation[] = ['harvest', 'manure', 'plough', 'cultivate', 'sow', 'fertilize', 'spray'];
const ctxOf = (sim: Simulation) => ({ state: sim.state, content: sim.content, world: sim.world, events: [] });

function build(sim: Simulation, defId: string) {
  const spot = findFreeSpot(ctxOf(sim), defId, 0);
  const r = sim.execute({ type: 'PlaceBuilding', defId, ...spot!, rot: 0 });
  if (!r.ok) throw new Error(r.error);
}

function farmerDay(sim: Simulation) {
  const ctx = ctxOf(sim);
  const s = sim.state;
  const free = (match: (d: ReturnType<typeof sim.content.machine>) => boolean) =>
    Object.values(s.machines).find(
      (m) => !m.busyJobId && m.condition > 10 && match(sim.content.machine(m.defId)),
    );
  for (const [id, st] of Object.entries(s.parcels)) {
    if (st.owner !== 'player' || st.busyJobId || sim.world.parcel(id).landUse !== 'arable') continue;
    const op = ORDER.find(
      (o) => !fieldOpBlocker(ctx, id, o) && (o !== 'manure' || (s.inventory.manure ?? 0) > 5),
    );
    if (!op) continue;
    const impl = free((d) => d.operations.includes(op));
    const tractor =
      free((d) => d.category === 'tractor' && (d.powerHp ?? 0) >= 45) ??
      free((d) => d.category === 'tractor');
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
      queue: true,
    } as never);
  }
  for (const [k, min] of [
    ['fertilizer', 200],
    ['spray', 3],
    ['feed-mix', 400],
  ] as const)
    if ((s.inventory[k] ?? 0) < min && s.cash > 3000)
      sim.execute({ type: 'OrderMaterials', commodity: k, amount: min * 3 });
  for (const c of sim.content.crops)
    if (c.id !== 'grass' && (s.inventory[c.seed] ?? 0) < 60 && s.cash > 4000)
      sim.execute({ type: 'OrderMaterials', commodity: c.seed, amount: 100 });
  // płody: zboże zostaje na paszę (kury i tuczniki), reszta do skupu
  for (const [k, v] of Object.entries(s.inventory)) {
    const cd = sim.content.commodity(k);
    if (cd.sellable && v > 0 && cd.feed?.group !== 'grain')
      sim.execute({ type: 'SellCommodity', commodity: k, amount: v });
  }
  for (const m of Object.values(s.machines))
    if (m.condition < 30 && !m.busyJobId) sim.execute({ type: 'RepairMachine', machineId: m.id });
  // zwierzęta: sprzedaż gotowych tuczników i nowa partia, weterynarz
  const pigs = group(ctx, 'pigs');
  for (const bt of [...(pigs.batches ?? [])])
    if (bt.weightKg >= 115)
      sim.execute({ type: 'SellAnimals', animalId: 'pigs', count: bt.count, batchId: bt.id });
  if (pigs.count === 0 && s.buildings.some((b) => b.defId === 'piggery' && b.status === 'ready'))
    sim.execute({ type: 'BuyAnimals', animalId: 'pigs', count: 40 });
  if (
    group(ctx, 'hens').count === 0 &&
    s.buildings.some((b) => b.defId === 'henhouse' && b.status === 'ready')
  )
    sim.execute({ type: 'BuyAnimals', animalId: 'hens', count: 200 });
  for (const a of ['hens', 'pigs'])
    if (group(ctx, a).count > 0 && group(ctx, a).health < 60) sim.execute({ type: 'CallVet', animalId: a });
  if (laborFactor(ctx) < 1) {
    const o = s.workers.candidates.find((w) => w.role === 'animals');
    if (o) sim.execute({ type: 'HireWorker', candidateId: o.id });
  }
  sim.execute({ type: 'ApplySubsidy' });
}

describe('rok gospodarstwa z hodowlą', () => {
  it('kredyt, budynki, zwierzęta, pracownicy, dopłaty – rok bez błędów i z sensownym bilansem', () => {
    let sim = newSim(77);
    const s0 = sim.state;
    // start: kredyt inwestycyjny pod zastaw – zdolność rośnie z majątkiem
    s0.cash += 150000; // oszczędności rodziny (test ekonomii hodowli, nie startu od zera)
    expect(sim.execute({ type: 'TakeLoan', kind: 'investment', amount: 30000, months: 60 }).ok).toBe(true);
    build(sim, 'henhouse');
    build(sim, 'piggery');
    giveMachine(sim, 'ursus-c360');
    giveMachine(sim, 'manure-spreader-t088');
    // dzierżawa najbliższej działki, żeby przekroczyć 1 ha
    const lease = Object.entries(s0.parcels).find(
      ([id, p]) => p.leaseOffer > 0 && sim.world.parcel(id).landUse === 'arable',
    );
    if (lease) sim.execute({ type: 'LeaseParcel', parcelId: lease[0] });
    // kierowca sezonowy na wiosnę (drugi zestaw w polu); oborowy dopiero, gdy zabraknie rąk
    const driver = s0.workers.candidates.find((w) => w.role === 'driver' && w.contract === 'seasonal');
    if (driver) sim.execute({ type: 'HireWorker', candidateId: driver.id });
    runJobs(sim, 144 * 30);
    const start = netWorth(ctxOf(sim)).total;
    for (let day = 1; day <= 365; day++) {
      for (let h = 0; h < 4; h++) {
        farmerDay(sim);
        sim.advance(TICKS_PER_DAY / 4);
      }
      for (const [k, v] of Object.entries(sim.state.inventory)) expect(v, k).toBeGreaterThanOrEqual(0);
      if (day % 61 === 0) {
        const json = JSON.stringify(sim.state);
        const loaded = migrate(JSON.parse(json), sim.content, sim.world);
        sim = new (sim.constructor as typeof Simulation)(loaded, sim.content, sim.world);
      }
    }
    const L = sim.state.ledger;
    const sum = (cat: string) =>
      Math.round(L.filter((e) => e.category === cat).reduce((a, e) => a + e.amount, 0));
    const report = {
      netStart: start,
      netEnd: netWorth(ctxOf(sim)).total,
      cash: Math.round(sim.state.cash),
      sale: sum('sale'),
      animals: sum('animals'),
      wages: sum('wages'),
      loanPay: sum('loan-payment'),
      subsidy: sum('subsidy'),
      maintenance: sum('maintenance'),
      fuel: sum('fuel'),
      materials: sum('purchase-materials'),
      hens: group(ctxOf(sim), 'hens').count,
      pigsSold: L.filter((e) => e.note.startsWith('Sprzedaż żywca')).length,
    };
    console.log('Bilans roku gospodarstwa z hodowlą:', report);
    expect(report.loanPay).toBeLessThan(0);
    expect(report.pigsSold).toBeGreaterThan(0);
    expect(report.netEnd).toBeGreaterThan(report.netStart * 0.85);
    expect(report.hens).toBeGreaterThan(150);
    if (lease) expect(report.subsidy).toBeGreaterThan(0);
    expect(L.some((e) => e.note.startsWith('Odbiór: Jaja'))).toBe(true);
  }, 120000);
});
