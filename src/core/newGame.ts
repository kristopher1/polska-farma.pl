import { hashString } from './rng';
import type { Content } from './content/content';
import type { Ctx } from './ctx';
import { fillWeatherAhead, rollWeather } from './systems/weather';
import { usedMarketDaily } from './systems/usedMarket';
import { ensureFarmyard } from './systems/buildings';
import { workersDaily } from './systems/workers';
import { updatePrices, seasonalTarget } from './systems/market';
import { refreshListings } from './systems/land';
import { ensureVillage } from './systems/village';
import { stageFor } from './systems/crops';
import { rngNext, seedRng } from './rng';
import { SCHEMA_VERSION, type Difficulty, type GameState, type ParcelState } from './state';
import { dateToTick, tickToDate, TICKS_PER_DAY } from './time';
import type { WorldIndex } from './world';

export interface NewGameOptions {
  farmName: string;
  mode: 'normal' | 'god';
  tractorId: string;
  seed: number;
  difficulty?: Difficulty;
  tutorial?: boolean;
}

export function newGame(content: Content, world: WorldIndex, opts: NewGameOptions): GameState {
  const b = content.balance;
  const startTick = dateToTick(1, b.startDate.month, b.startDate.day, b.startDate.hour);
  const state: GameState = {
    schemaVersion: SCHEMA_VERSION,
    meta: {
      farmName: opts.farmName,
      mode: opts.mode,
      difficulty: opts.difficulty ?? 'normal',
      seed: opts.seed,
      worldId: world.world.id,
      startTick,
    },
    clock: { tick: startTick, speed: 1 },
    rng: seedRng(opts.seed),
    nextId: 1,
    cash: 0,
    ledger: [],
    inventory: {},
    parcels: {},
    machines: {},
    jobs: [],
    market: { prices: {}, history: {} },
    weather: { dayIndex: 0, tempC: 0, rain: false, kind: 'sunny' },
    weatherAhead: [],
    usedMachines: [],
    buildings: [],
    animals: { groups: {}, pending: {}, lastCollect: {}, feedBlocked: [], lastFeed: {} },
    workers: { staff: [], candidates: [], nextRefreshDay: 0 },
    finance: { loans: [], claims: [] },
    village: { farmers: [], tenders: [], nextTenderTick: 0, groups: {} },
    skills: { xp: 0, perks: [] },
    economy: { landIndex: 1, landHistory: [], daily: [] },
    log: [],
    tutorial: opts.tutorial ? 0 : null,
    settings: { theme: 'yellow', nameSet: 'real' },
  };
  const ctx: Ctx = { state, content, world, events: [] };
  const rng = state.rng;

  // działki: gracz ma działki startowe, reszta należy do sąsiadów (NPC)
  const winter = content.crops.filter((c) => c.winter);
  for (const wp of world.world.parcels) {
    const player = world.world.startParcels.includes(wp.id);
    const st: ParcelState = {
      owner: player ? 'player' : 'npc',
      forSale: false,
      askPrice: 0,
      leaseOffer: 0,
      surface: 'stubble',
      crop: null,
      busyJobId: null,
      lastOps: [],
    };
    if (!player && wp.landUse === 'arable') {
      const r = rngNext(rng);
      if (r < 0.45 && winter.length) {
        const def = winter[Math.floor(rngNext(rng) * winter.length)]!;
        const gdd = def.stagesGdd[0]! + rngNext(rng) * 120;
        st.crop = {
          cropId: def.id,
          sownTick: startTick - 150 * TICKS_PER_DAY,
          gdd,
          stage: stageFor(gdd, def.stagesGdd),
          sowFactor: 1,
          fertilized: true,
          sprayed: true,
          rainDays: 0,
          growDays: 0,
        };
        st.surface = 'sown';
      } else if (r < 0.75) st.surface = 'ploughed';
    }
    if (wp.landUse === 'meadow') {
      // łąka bez „uprawy” – stan trawy i pokosu w st.meadow (systems/meadow.ts)
      st.surface = 'grass';
      st.meadow = { grassTph: 0.6, cutsThisYear: 0, swath: null, bales: null };
    }
    if (wp.landUse === 'arable') {
      // przedplon po poprzednim gospodarzu (stały dla działki, bez zużycia RNG gry)
      const prev = ['wheat-winter', 'rye-winter', 'barley-spring', 'potato', 'rapeseed-winter', 'corn'];
      const pick = prev[hashString(`prev:${wp.id}`) % prev.length]!;
      st.history = [{ cropId: pick, year: tickToDate(startTick).year - 1 }];
    }
    state.parcels[wp.id] = st;
  }

  // maszyny startowe
  const addMachine = (defId: string) => {
    const id = `m${state.nextId++}`;
    const old = content.machine(defId).ageClass === 'old';
    state.machines[id] = {
      id,
      defId,
      condition: old ? 88 : 100,
      hours: old ? 4200 : 0,
      busyJobId: null,
      boughtTick: startTick,
    };
  };
  if (opts.mode === 'god') {
    for (const m of content.machines) addMachine(m.id);
  } else {
    if (!content.starter.tractorChoices.includes(opts.tractorId))
      throw new Error('Niedozwolony ciągnik startowy');
    addMachine(opts.tractorId);
    for (const id of content.starter.equipment) addMachine(id);
  }
  const inv = opts.mode === 'god' ? b.godInventory : b.starterInventory;
  for (const [k, v] of Object.entries(inv)) state.inventory[k] = v;

  state.cash = opts.mode === 'god' ? b.startCash.god : b.difficulty[state.meta.difficulty].startCash;
  state.ledger.push({ tick: startTick, amount: state.cash, category: 'start', note: 'Kapitał startowy' });

  // rynek: ceny startowe + 180 dni historii do wykresu
  const startDay = Math.floor(startTick / TICKS_PER_DAY);
  for (const c of content.commodities) {
    if (c.sellable || c.marketPrice)
      state.market.prices[c.id] = seasonalTarget(c.basePrice, c.harvestDip, (startDay - 180 + 3650) % 365);
  }
  for (let d = startDay - 180; d <= startDay; d++) updatePrices(ctx, d);

  state.weather = rollWeather(ctx, startDay, null);
  fillWeatherAhead(ctx);
  ensureVillage(ctx);
  refreshListings(ctx, true);
  usedMarketDaily(ctx, true);
  ensureFarmyard(ctx);
  workersDaily(ctx, startDay, 0); // pierwsi kandydaci na rynku pracy (bez pensji)
  const d = tickToDate(startTick);
  state.log.unshift({
    tick: startTick,
    kind: 'good',
    text: `Założono gospodarstwo „${opts.farmName}” – Dworzyska, ${d.day}.0${d.month}. rok ${d.year}.`,
  });
  return state;
}
