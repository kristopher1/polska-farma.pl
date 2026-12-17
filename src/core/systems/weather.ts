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
