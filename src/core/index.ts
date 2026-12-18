import type { Content } from './content/content';
import { execute, type Command } from './commands';
import type { Ctx, Result } from './ctx';
import { EventBus, type DomainEvent } from './events';
import type { GameState } from './state';
import { growCrops } from './systems/crops';
import { meadowDaily } from './systems/meadow';
import { economyDaily } from './systems/economy';
import { processJobs } from './systems/jobs';
import { refreshListings } from './systems/land';
import { ensureVillage, villageDaily } from './systems/village';
import { ensureParcels } from './systems/parcels';
import { processingDaily } from './systems/processing';
import { skillsDaily } from './systems/skills';
import { updatePrices } from './systems/market';
import { npcDaily } from './systems/npc';
import { fillWeatherAhead, nextDayWeather } from './systems/weather';
import { usedMarketDaily } from './systems/usedMarket';
import { TICKS_PER_DAY, tickToDate } from './time';
import { buildingsDaily, ensureFarmyard } from './systems/buildings';
import { animalsDaily } from './systems/animals';
import { workersDaily } from './systems/workers';
import type { WorldIndex } from './world';

/**
 * Fasada symulacji. Jedyne wejścia: execute(komenda) i advance(ticki).
 * Wyjście: zdarzenia na EventBus + stan do odczytu.
 */
export class Simulation {
  readonly bus = new EventBus();
  constructor(
    public state: GameState,
    readonly content: Content,
    readonly world: WorldIndex,
  ) {
    // zapisy sprzed M6: prognoza uzupełnia się przy wczytaniu
    if ((state.weatherAhead?.length ?? 0) < content.balance.forecastDays) fillWeatherAhead(this.ctx());
    // zapisy sprzed M7: budynki startowe na placu siedliska
    ensureFarmyard(this.ctx());
    // zapisy sprzed M14: działki dołączonych obrębów (Latyczów)
    ensureParcels(this.ctx());
    // zapisy sprzed M12: sąsiedzi i ich działki
    ensureVillage(this.ctx());
  }

  private ctx(): Ctx {
    return { state: this.state, content: this.content, world: this.world, events: [] };
  }

  execute(cmd: Command): Result {
    const ctx = this.ctx();
    const r = execute(ctx, cmd);
    this.bus.emit(ctx.events);
    return r;
  }

  /** Przesuwa czas o `ticks` (np. 1 tick przy normalnej grze, 144×7 przy „+7 dni”). */
  advance(ticks: number): DomainEvent[] {
    const ctx = this.ctx();
    advanceCtx(ctx, ticks);
    this.bus.emit(ctx.events);
    return ctx.events;
  }
}

/** Czysta funkcja kroku symulacji (używana też w testach bez EventBus). */
export function advanceCtx(ctx: Ctx, ticks: number): void {
  const s = ctx.state;
  for (let i = 0; i < ticks; i++) {
    s.clock.tick++;
    if (s.clock.tick % TICKS_PER_DAY === 0) dailyUpdate(ctx);
    processJobs(ctx);
  }
}

/** Zmiana doby: pogoda (z kolejki prognozy) → wzrost → sąsiedzi → ceny → oferty ziemi i maszyn. Kolejność ma znaczenie dla determinizmu. */
function dailyUpdate(ctx: Ctx): void {
  const day = Math.floor(ctx.state.clock.tick / TICKS_PER_DAY);
  ctx.state.weather = nextDayWeather(ctx, day);
  fillWeatherAhead(ctx);
  growCrops(ctx);
  meadowDaily(ctx);
  npcDaily(ctx);
  updatePrices(ctx, day);
  villageDaily(ctx);
  refreshListings(ctx, false);
  usedMarketDaily(ctx, false);
  economyDaily(ctx, day);
  buildingsDaily(ctx, tickToDate(ctx.state.clock.tick).day);
  workersDaily(ctx, day, tickToDate(ctx.state.clock.tick).day);
  animalsDaily(ctx, day);
  processingDaily(ctx);
  skillsDaily(ctx);
  ctx.events.push({ type: 'DayStarted', dayIndex: day });
}

export type { Command } from './commands';
export type { Result } from './ctx';
