import type { Ctx } from '../ctx';
import { rngNext, rngNormal } from '../rng';
import type { Weather } from '../state';
import { tickToDate, TICKS_PER_DAY } from '../time';

/**
 * Pogoda dzienna: temperatura = średnia miesięczna + szum (z bezwładnością względem wczoraj),
 * opad z prawdopodobieństwem miesięcznym. Zimą opad przy temp. < 1°C to śnieg.
 */
export function rollWeather(ctx: Ctx, dayIndex: number, prev: Weather | null): Weather {
  const { climate } = ctx.content.balance;
  const date = tickToDate(dayIndex * TICKS_PER_DAY);
  const mean = climate.meanTempC[date.month - 1]!;
  const prevAnomaly = prev
    ? prev.tempC - climate.meanTempC[tickToDate(prev.dayIndex * TICKS_PER_DAY).month - 1]!
    : 0;
  const anomaly = prevAnomaly * 0.6 + rngNormal(ctx.state.rng, 0, climate.tempNoiseC * 0.8);
  const tempC = Math.round((mean + anomaly) * 10) / 10;
  const rain = rngNext(ctx.state.rng) < climate.rainChance[date.month - 1]!;
  let kind: Weather['kind'];
  const r = rngNext(ctx.state.rng);
  if (rain) {
    if (tempC < 1) kind = 'snow';
    else if (date.month >= 5 && date.month <= 8 && r < 0.18) kind = 'storm';
    else kind = 'rain';
  } else if ((date.month >= 10 || date.month <= 3) && r < 0.15) kind = 'fog';
  else kind = r < 0.55 ? 'sunny' : 'cloudy';
  return { dayIndex, tempC, rain, kind };
}

export const WEATHER_NAMES: Record<Weather['kind'], string> = {
  sunny: 'Słonecznie',
  cloudy: 'Pochmurno',
  rain: 'Deszcz',
  snow: 'Śnieg',
  fog: 'Mgła',
  storm: 'Burza',
};

/** Uzupełnia kolejkę rzeczywistej pogody na najbliższe dni (źródło prognozy). */
export function fillWeatherAhead(ctx: Ctx): void {
  const s = ctx.state;
  s.weatherAhead ??= [];
  const today = s.weather.dayIndex;
  s.weatherAhead = s.weatherAhead.filter((w) => w.dayIndex > today);
  while (s.weatherAhead.length < ctx.content.balance.forecastDays) {
    const last = s.weatherAhead[s.weatherAhead.length - 1] ?? s.weather;
    s.weatherAhead.push(rollWeather(ctx, last.dayIndex + 1, last));
  }
}

/** Pogoda na nowy dzień: z kolejki prognozy (jeśli jest), inaczej losowana na bieżąco. */
export function nextDayWeather(ctx: Ctx, day: number): Weather {
  const ahead = ctx.state.weatherAhead ?? [];
  while (ahead.length && ahead[0]!.dayIndex < day) ahead.shift();
  const w = ahead[0]?.dayIndex === day ? ahead.shift()! : rollWeather(ctx, day, ctx.state.weather);
  return w;
}

export interface ForecastDay {
  dayIndex: number;
  tempC: number;
  /** Prawdopodobieństwo opadu 0–100 (co 10%). */
  rainPct: number;
  kind: Weather['kind'];
}

/** Szum prognozy: stały dla (ziarno, dzień wydania, dzień prognozy) i nie zużywa RNG gry. */
function noise01(seed: number, issued: number, day: number, salt: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(issued + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (day * 2654435761), 0x27d4eb2f) ^ Math.imul(salt + 7, 0x165667b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/**
 * Prognoza widziana przez gracza: rzeczywista pogoda z błędem rosnącym z odległością.
 * Na jutro prawie pewna, na tydzień naprzód – orientacyjna (czasem się myli).
 */
export function forecast(ctx: Ctx): ForecastDay[] {
  const s = ctx.state;
  const issued = s.weather.dayIndex;
  return (s.weatherAhead ?? []).map((w) => {
    const k = w.dayIndex - issued;
    const n = (salt: number) => noise01(s.meta.seed, issued, w.dayIndex, salt);
    const tempC = Math.round(w.tempC + (n(1) - 0.5) * 1.6 * k);
    const err = 0.04 + 0.05 * k + n(2) * 0.08;
    let p = w.rain ? 0.95 - err : 0.05 + err * 0.8;
    if (n(3) < err * 0.5) p = 1 - p; // prognoza chybiona
    const rainPct = Math.max(0, Math.min(100, Math.round(p * 10) * 10));
    let kind: Weather['kind'];
    if (rainPct >= 50) kind = w.rain ? w.kind : tempC < 1 ? 'snow' : 'rain';
    else kind = w.rain ? 'cloudy' : w.kind === 'storm' ? 'cloudy' : w.kind;
    return { dayIndex: w.dayIndex, tempC, rainPct, kind };
  });
}
