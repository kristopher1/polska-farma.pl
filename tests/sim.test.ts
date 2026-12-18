import { describe, expect, it } from 'vitest';
import { advanceCtx } from '../src/core';
import { stageFor } from '../src/core/systems/crops';
import { landValue } from '../src/core/systems/land';
import { TICKS_PER_DAY, tickToDate } from '../src/core/time';
import { machineByDef, newSim, runJobs } from './helpers';

const days = (n: number) => n * TICKS_PER_DAY;

describe('nowa gra', () => {
  it('zestaw startowy jak w prototypie, bez duplikatów, 15 000 zł', () => {
    const sim = newSim();
    const defs = Object.values(sim.state.machines)
      .map((m) => m.defId)
      .sort();
    expect(defs).toEqual(
      [
        'bizon-z056',
        'harrow-28',
        'plough-2',
        'seeder-25',
        'spreader-600',
        'sprayer-600',
        'trailer-4t',
        'ursus-c330',
      ].sort(),
    );
    expect(sim.state.cash).toBe(15000);
    expect(tickToDate(sim.state.clock.tick)).toMatchObject({ month: 3, day: 1, hour: 6 });
    expect(sim.state.parcels['T.227']!.owner).toBe('player');
  });
});

describe('determinizm', () => {
  it('to samo ziarno → identyczny stan po 200 dniach', () => {
    const a = newSim(7),
      b = newSim(7);
    a.advance(days(200));
    b.advance(days(200));
    expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state));
  });
  it('stan po serializacji JSON kontynuuje identycznie', () => {
    const a = newSim(9);
    a.advance(days(30));
    const b = newSim(9);
    b.state = JSON.parse(JSON.stringify(a.state));
    a.advance(days(60));
    b.advance(days(60));
    expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state));
  });
});

describe('wzrost upraw', () => {
  it('fazy wg progów stopniodni', () => {
    expect(stageFor(0, [100, 200, 300, 400, 500])).toBe(0);
    expect(stageFor(250, [100, 200, 300, 400, 500])).toBe(2);
    expect(stageFor(999, [100, 200, 300, 400, 500])).toBe(5);
  });
  it('zimą uprawa prawie nie rośnie, latem szybko', () => {
    const sim = newSim(3);
    const ctx = { state: sim.state, content: sim.content, world: sim.world, events: [] };
    const p = sim.state.parcels['T.227']!;
    p.surface = 'cultivated';
    p.crop = {
      cropId: 'wheat-spring',
      sownTick: 0,
      gdd: 0,
      stage: 0,
      sowFactor: 1,
      fertilized: true,
      sprayed: true,
      rainDays: 0,
      growDays: 0,
    };
    // przewiń do 1 grudnia i zmierz przyrost przez 30 dni zimy
    advanceCtx(ctx, days(275));
    p.crop!.gdd = 0;
    p.crop!.stage = 0;
    advanceCtx(ctx, days(30));
    const winterGdd = p.crop!.gdd;
    // to samo w lipcu
    advanceCtx(ctx, days(180)); // 31 grudnia + 180 dni = 29 czerwca
    p.crop!.gdd = 0;
    p.crop!.stage = 0;
    advanceCtx(ctx, days(30));
    expect(tickToDate(sim.state.clock.tick).month).toBe(7);
    expect(winterGdd).toBeLessThan(60);
    expect(p.crop!.gdd).toBeGreaterThan(400);
  });
});

describe('pełny cykl: orka → uprawa → siew → nawożenie → oprysk → zbiór', () => {
  function season(fertilize: boolean, spray: boolean, seed = 11) {
    const sim = newSim(seed, 'god');
    const tr = machineByDef(sim, 'ursus-c330');
    const run = (op: Parameters<typeof sim.execute>[0]) => {
      const r = sim.execute(op);
      expect(r).toEqual({ ok: true });
      runJobs(sim);
    };
    run({
      type: 'DispatchFieldWork',
      parcelId: 'T.227',
      op: 'plough',
      tractorId: tr,
      implementId: machineByDef(sim, 'plough-2'),
    });
    run({
      type: 'DispatchFieldWork',
      parcelId: 'T.227',
      op: 'cultivate',
      tractorId: tr,
      implementId: machineByDef(sim, 'harrow-28'),
    });
    const seedBefore = sim.state.inventory['seed-wheat']!;
    run({
      type: 'DispatchFieldWork',
      parcelId: 'T.227',
      op: 'sow',
      tractorId: tr,
      implementId: machineByDef(sim, 'seeder-25'),
      cropId: 'wheat-spring',
    });
    expect(sim.state.parcels['T.227']!.crop!.cropId).toBe('wheat-spring');
    // zużycie nasion = 230 kg/ha × powierzchnia pola (działka bez placu siedliska)
    const ha = sim.world.parcel('T.227').areaHa;
    expect(ha).toBeLessThan(0.6045);
    expect(seedBefore - sim.state.inventory['seed-wheat']!).toBeCloseTo(Math.ceil(230 * ha * 10) / 10, 1);
    if (fertilize)
      run({
        type: 'DispatchFieldWork',
        parcelId: 'T.227',
        op: 'fertilize',
        tractorId: tr,
        implementId: machineByDef(sim, 'spreader-600'),
      });
    if (spray)
      run({
        type: 'DispatchFieldWork',
        parcelId: 'T.227',
        op: 'spray',
        tractorId: tr,
        implementId: machineByDef(sim, 'sprayer-600'),
      });
    let guard = 0;
    while (sim.state.parcels['T.227']!.crop!.stage < 5 && guard++ < 250) sim.advance(TICKS_PER_DAY);
    expect(sim.state.parcels['T.227']!.crop!.stage).toBe(5);
    const month = tickToDate(sim.state.clock.tick).month;
    expect(month).toBeGreaterThanOrEqual(7);
    expect(month).toBeLessThanOrEqual(9);
    run({
      type: 'DispatchFieldWork',
      parcelId: 'T.227',
      op: 'harvest',
      tractorId: null,
      implementId: machineByDef(sim, 'bizon-z056'),
    });
    expect(sim.state.parcels['T.227']!.crop).toBeNull();
    return sim.state.inventory['wheat'] ?? 0;
  }
  it('plon zależy od zabiegów; pominięcie nigdy nie pomaga', () => {
    const full = season(true, true);
    const none = season(false, false);
    const ha = newSim().world.parcel('T.227').areaHa;
    expect(full / ha).toBeGreaterThan(3.5);
    expect(full / ha).toBeLessThan(7);
    expect(none).toBeLessThan(full);
  });
});

describe('walidacja komend', () => {
  it('za słaby ciągnik nie uciągnie maszyny', () => {
    const sim = newSim();
    sim.state.machines['mx'] = {
      id: 'mx',
      defId: 'plough-3',
      condition: 100,
      hours: 0,
      busyJobId: null,
      boughtTick: 0,
    };
    const r = sim.execute({
      type: 'DispatchFieldWork',
      parcelId: 'T.227',
      op: 'plough',
      tractorId: machineByDef(sim, 'ursus-c330'),
      implementId: 'mx',
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Za mało mocy/);
  });
  it('siew bez nasion – czytelny komunikat, nic nie zużyte', () => {
    const sim = newSim();
    const p = sim.state.parcels['T.227']!;
    p.surface = 'ploughed';
    delete sim.state.inventory['seed-wheat'];
    const cash = sim.state.cash;
    const r = sim.execute({
      type: 'DispatchFieldWork',
      parcelId: 'T.227',
      op: 'sow',
      tractorId: machineByDef(sim, 'ursus-c330'),
      implementId: machineByDef(sim, 'seeder-25'),
      cropId: 'wheat-spring',
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Brakuje: Nasiona pszenicy/);
    expect(sim.state.cash).toBe(cash);
  });
  it('siew na ściernisku niedozwolony; ten sam ciągnik nie jedzie w dwa miejsca', () => {
    const sim = newSim();
    const tr = machineByDef(sim, 'ursus-c330');
    expect(
      sim.execute({
        type: 'DispatchFieldWork',
        parcelId: 'T.227',
        op: 'sow',
        tractorId: tr,
        implementId: machineByDef(sim, 'seeder-25'),
        cropId: 'wheat-spring',
      }).ok,
    ).toBe(false);
    expect(
      sim.execute({
        type: 'DispatchFieldWork',
        parcelId: 'T.227',
        op: 'plough',
        tractorId: tr,
        implementId: machineByDef(sim, 'plough-2'),
      }).ok,
    ).toBe(true);
    expect(
      sim.execute({
        type: 'DispatchFieldWork',
        parcelId: 'T.234',
        op: 'cultivate',
        tractorId: tr,
        implementId: machineByDef(sim, 'harrow-28'),
      }).ok,
    ).toBe(false);
  });
});

describe('kolejka zadań', () => {
  it('wąski pas: liczba przejazdów = szerokość / szerokość robocza; czasy faz rosną', () => {
    const sim = newSim();
    sim.execute({
      type: 'DispatchFieldWork',
      parcelId: 'T.240',
      op: 'plough',
      tractorId: machineByDef(sim, 'ursus-c330'),
      implementId: machineByDef(sim, 'plough-2'),
    });
    const job = sim.state.jobs[0]!;
    expect(job.data.kind === 'field' && job.data.passes).toBe(Math.ceil(6.1 / 0.7));
    const [t, w, r] = job.phases;
    expect(t!.end).toBe(w!.start);
    expect(w!.end).toBe(r!.start);
    expect(job.end).toBe(r!.end);
  });
  it('zadanie przetrwa zapis/odczyt i skutek pracy pojawia się po fazie pracy', () => {
    const sim = newSim();
    sim.execute({
      type: 'DispatchFieldWork',
      parcelId: 'T.227',
      op: 'plough',
      tractorId: machineByDef(sim, 'ursus-c330'),
      implementId: machineByDef(sim, 'plough-2'),
    });
    const job = sim.state.jobs[0]!;
    const work = job.phases[1]!;
    sim.advance(work.end - sim.state.clock.tick - 1);
    sim.state = JSON.parse(JSON.stringify(sim.state)); // „odświeżenie strony”
    expect(sim.state.parcels['T.227']!.surface).toBe('stubble');
    sim.advance(1);
    expect(sim.state.parcels['T.227']!.surface).toBe('ploughed');
    expect(sim.state.jobs).toHaveLength(1); // jeszcze wraca
    runJobs(sim);
    expect(Object.values(sim.state.machines).every((m) => m.busyJobId === null)).toBe(true);
  });
  it('dostawa materiałów jest zadaniem w stanie gry (pieniądze nie przepadają po odświeżeniu)', () => {
    const sim = newSim();
    sim.execute({ type: 'OrderMaterials', commodity: 'fertilizer', amount: 500 });
    expect(sim.state.jobs).toHaveLength(1);
    expect(sim.state.cash).toBe(15000 - 1050);
    sim.state = JSON.parse(JSON.stringify(sim.state));
    runJobs(sim);
    expect(sim.state.inventory['fertilizer']).toBe(800);
  });
  it('płatne przyspieszenie kończy zadanie od razu i nanosi skutek', () => {
    const sim = newSim();
    sim.execute({
      type: 'DispatchFieldWork',
      parcelId: 'T.227',
      op: 'plough',
      tractorId: machineByDef(sim, 'ursus-c330'),
      implementId: machineByDef(sim, 'plough-2'),
    });
    const id = sim.state.jobs[0]!.id;
    expect(sim.execute({ type: 'SpeedUpJob', jobId: id }).ok).toBe(true);
    expect(sim.state.jobs).toHaveLength(0);
    expect(sim.state.parcels['T.227']!.surface).toBe('ploughed');
  });
});

describe('rynek', () => {
  it('ceny zmienne, dodatnie, z sezonowym dołkiem w żniwa', () => {
    const sim = newSim(5);
    sim.advance(days(365));
    const h = sim.state.market.history['wheat']!;
    const prices = h.map((x) => x[1]);
    expect(Math.min(...prices)).toBeGreaterThan(400);
    expect(new Set(prices).size).toBeGreaterThan(100);
    const avg = (m: number) => {
      const xs = h.filter(([d]) => tickToDate(d * TICKS_PER_DAY).month === m).map((x) => x[1]);
      return xs.reduce((a, b) => a + b, 0) / xs.length;
    };
    expect(avg(8)).toBeLessThan(avg(2));
  });
  it('sprzedaż ze skupu po bieżącej cenie', () => {
    const sim = newSim();
    sim.state.inventory['wheat'] = 2;
    const price = sim.state.market.prices['wheat']!;
    sim.execute({ type: 'SellCommodity', commodity: 'wheat', amount: 2 });
    expect(sim.state.cash).toBe(15000 + Math.round(2 * price));
    expect(sim.state.inventory['wheat']).toBeUndefined();
  });
});

describe('rynek ziemi', () => {
  it('zakup działki na sprzedaż; cena zależy od klasy gleby', () => {
    const sim = newSim(1, 'god');
    const good = sim.state.parcels['T.300']!,
      bad = sim.state.parcels['T.301']!;
    good.forSale = true;
    good.askPrice = 0;
    bad.forSale = true;
    bad.askPrice = 0;
    const ctx = { state: sim.state, content: sim.content, world: sim.world, events: [] };
    // wycena za ha: klasa II > klasa V
    expect(landValue(ctx, 'T.300') / 0.8).toBeGreaterThan(landValue(ctx, 'T.301') / 0.45);
    good.askPrice = 50000;
    const cash = sim.state.cash;
    expect(sim.execute({ type: 'BuyParcel', parcelId: 'T.300' }).ok).toBe(true);
    expect(sim.state.parcels['T.300']!.owner).toBe('player');
    expect(sim.state.cash).toBe(cash - 50000);
    expect(sim.execute({ type: 'BuyParcel', parcelId: 'T.300' }).ok).toBe(false);
  });
  it('nie można kupić działki, której nikt nie sprzedaje', () => {
    const sim = newSim();
    sim.state.parcels['T.301']!.forSale = false;
    expect(sim.execute({ type: 'BuyParcel', parcelId: 'T.301' }).ok).toBe(false);
  });
});
