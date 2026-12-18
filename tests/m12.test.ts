import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/core';
import { previewFieldWork } from '../src/core/commands';
import { migrate } from '../src/core/migrations';
import { SCHEMA_VERSION } from '../src/core/state';
import { fieldGeom, fieldMembers, groupActive, groupOf } from '../src/core/systems/consolidation';
import { farmerOf, npcBids, villageState } from '../src/core/systems/village';
import { TICKS_PER_DAY } from '../src/core/time';
import { giveMachine, machineByDef, newSim, runJobs } from './helpers';

const ctxOf = (sim: Simulation) => ({ state: sim.state, content: sim.content, world: sim.world, events: [] });

describe('sąsiedzi', () => {
  it('nowa gra: sąsiedzi mają nazwiska i wszystkie działki rolne NPC mają gospodarza', () => {
    const sim = newSim(1);
    const ctx = ctxOf(sim);
    const v = villageState(ctx);
    expect(v.farmers).toHaveLength(sim.content.balance.village.farmers);
    expect(new Set(v.farmers.map((f) => f.name)).size).toBe(v.farmers.length);
    for (const [id, st] of Object.entries(sim.state.parcels)) {
      const u = sim.world.parcel(id).landUse;
      if (st.owner === 'npc' && (u === 'arable' || u === 'meadow'))
        expect(farmerOf(ctx, id), id).not.toBeNull();
    }
  });

  it('działka sprzedana przez gracza wraca do sąsiada', () => {
    const sim = newSim(2);
    expect(sim.execute({ type: 'SellParcel', parcelId: 'T.240' }).ok).toBe(true);
    sim.advance(TICKS_PER_DAY);
    expect(farmerOf(ctxOf(sim), 'T.240')).not.toBeNull();
  });
});

describe('przetargi KOWR', () => {
  /** Przewija do pierwszego przetargu. */
  function firstTender(sim: Simulation) {
    for (let i = 0; i < 80 && villageState(ctxOf(sim)).tenders.length === 0; i++) sim.advance(TICKS_PER_DAY);
    const t = villageState(ctxOf(sim)).tenders[0];
    if (!t) throw new Error('brak przetargu');
    return t;
  }

  it('przetarg pojawia się, oferta poniżej ceny wywoławczej odrzucona, wadium pobrane', () => {
    const sim = newSim(3);
    sim.state.cash = 1e6;
    const t = firstTender(sim);
    expect(t.startPrice).toBeGreaterThan(0);
    expect(sim.execute({ type: 'BidTender', tenderId: t.id, amount: t.startPrice - 100 }).ok).toBe(false);
    const cash = sim.state.cash;
    expect(sim.execute({ type: 'BidTender', tenderId: t.id, amount: t.startPrice }).ok).toBe(true);
    expect(sim.state.cash).toBe(cash - Math.round(t.startPrice * 0.1));
    // zmiana oferty nie pobiera drugiego wadium
    expect(sim.execute({ type: 'BidTender', tenderId: t.id, amount: t.startPrice + 1000 }).ok).toBe(true);
    expect(sim.state.cash).toBe(cash - Math.round(t.startPrice * 0.1));
    // wycofanie zwraca wadium
    expect(sim.execute({ type: 'WithdrawBid', tenderId: t.id }).ok).toBe(true);
    expect(sim.state.cash).toBe(cash);
  });

  it('wyższa oferta wygrywa: działka gracza, zapłata po odliczeniu wadium', () => {
    const sim = newSim(4);
    sim.state.cash = 1e6;
    const t = firstTender(sim);
    const best = npcBids(ctxOf(sim), t)[0]?.amount ?? t.startPrice;
    const offer = best + 1000;
    sim.execute({ type: 'BidTender', tenderId: t.id, amount: offer });
    const cash = sim.state.cash;
    sim.advance(TICKS_PER_DAY * 15);
    expect(sim.state.parcels[t.parcelId]!.owner).toBe('player');
    const paid = sim.state.ledger.filter((e) => e.category === 'land-buy' && e.note.includes('Przetarg'));
    expect(paid).toHaveLength(1);
    expect(paid[0]!.amount).toBe(-(offer - Math.round(t.startPrice * 0.1)));
    expect(sim.state.cash).toBeLessThan(cash);
  });

  it('niższa oferta przegrywa: wadium wraca, działka u sąsiada', () => {
    const sim = newSim(5);
    sim.state.cash = 1e6;
    const t = firstTender(sim);
    const bids = npcBids(ctxOf(sim), t);
    if (!bids.length || bids[0]!.amount <= t.startPrice) return; // brak konkurencji w tym ziarnie
    sim.execute({ type: 'BidTender', tenderId: t.id, amount: t.startPrice });
    const cash = sim.state.cash;
    sim.advance(TICKS_PER_DAY * 15);
    expect(sim.state.parcels[t.parcelId]!.owner).toBe('npc');
    expect(sim.state.parcels[t.parcelId]!.npcId).toBe(bids[0]!.farmer.id);
    const refund = sim.state.ledger.filter((e) => e.note.startsWith('Zwrot wadium'));
    expect(refund).toHaveLength(1);
    expect(refund[0]!.amount).toBe(Math.round(t.startPrice * 0.1));
    void cash;
  });
});

describe('scalanie', () => {
  const syncStubble = (sim: Simulation, ids: string[]) => {
    for (const id of ids) {
      const st = sim.state.parcels[id]!;
      st.crop = null;
      st.surface = 'stubble';
      st.manured = false;
    }
  };

  it('warunki: sąsiedztwo, własność, jednakowy stan', () => {
    const sim = newSim(6);
    syncStubble(sim, ['T.227', 'T.234', 'T.240']);
    expect(sim.execute({ type: 'Consolidate', parcelIds: ['T.227', 'T.240'] }).ok).toBe(false); // nie przylegają
    expect(sim.execute({ type: 'Consolidate', parcelIds: ['T.240', 'T.300'] }).ok).toBe(false); // nie moja
    sim.state.parcels['T.234']!.surface = 'ploughed';
    expect(sim.execute({ type: 'Consolidate', parcelIds: ['T.234', 'T.240'] }).ok).toBe(false); // różny stan
  });

  it('pole scalone działa po procedurze: jedna praca na obu działkach, krócej niż osobno', () => {
    const sim = newSim(7);
    sim.state.cash = 1e5;
    syncStubble(sim, ['T.234', 'T.240']);
    const ctx = ctxOf(sim);
    const tr = machineByDef(sim, 'ursus-c330');
    const pl = machineByDef(sim, 'plough-2');
    const cmd = (p: string) => ({
      type: 'DispatchFieldWork' as const,
      parcelId: p,
      op: 'plough' as const,
      tractorId: tr,
      implementId: pl,
    });
    const dur = (p: string) => {
      const r = previewFieldWork(ctx, cmd(p));
      if (!r.ok) throw new Error(r.error);
      return r.plan.workH + r.plan.refillH + 2 * r.plan.travelH;
    };
    const separate = dur('T.234') + dur('T.240');
    const cash = sim.state.cash;
    const cr = sim.execute({ type: 'Consolidate', parcelIds: ['T.234', 'T.240'] });
    expect(cr.ok ? '' : cr.error).toBe('');
    expect(sim.state.cash).toBe(cash - (1500 + 2 * 400));
    const g = groupOf(ctx, 'T.234')!;
    expect(groupActive(ctx, g)).toBe(false);
    expect(fieldMembers(ctx, 'T.234')).toEqual(['T.234']);
    expect(sim.execute({ type: 'SellParcel', parcelId: 'T.240' }).ok).toBe(false);
    sim.advance(TICKS_PER_DAY * 31);
    expect(groupActive(ctx, g)).toBe(true);
    expect(fieldGeom(ctx, 'T.240').areaHa).toBeCloseTo(
      sim.world.parcel('T.234').areaHa + sim.world.parcel('T.240').areaHa,
      6,
    );
    const merged = dur('T.234');
    expect(merged).toBeLessThan(separate);
    expect(sim.execute(cmd('T.240')).ok).toBe(true);
    expect(sim.state.parcels['T.234']!.busyJobId).toBe(sim.state.parcels['T.240']!.busyJobId);
    runJobs(sim);
    expect(sim.state.parcels['T.234']!.surface).toBe('ploughed');
    expect(sim.state.parcels['T.240']!.surface).toBe('ploughed');
    expect(sim.state.parcels['T.234']!.busyJobId).toBeNull();
    // podział
    expect(sim.execute({ type: 'SplitField', groupId: g.id }).ok).toBe(true);
    expect(sim.state.parcels['T.234']!.groupId).toBeUndefined();
    void giveMachine;
  });
});

describe('migracja v8 → v9', () => {
  it('stary zapis: sąsiedzi przypisani przy wczytaniu', () => {
    const sim = newSim(8);
    const v8 = JSON.parse(JSON.stringify(sim.state));
    v8.schemaVersion = 8;
    delete v8.village;
    for (const p of Object.values(v8.parcels) as { npcId?: string }[]) delete p.npcId;
    const s = migrate(v8, sim.content, sim.world);
    expect(s.schemaVersion).toBe(SCHEMA_VERSION);
    const sim2 = new Simulation(s, sim.content, sim.world);
    expect(sim2.state.village.farmers.length).toBe(sim.content.balance.village.farmers);
    expect(sim2.state.parcels['T.300']!.npcId).toBeDefined();
    sim2.advance(TICKS_PER_DAY * 2);
  });
});
