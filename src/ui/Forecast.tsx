import { env, useGameVersion } from '../app/store';
import { forecast, WEATHER_NAMES } from '../core/systems/weather';
import type { Weather } from '../core/state';
import { tickToDate, TICKS_PER_DAY } from '../core/time';

export const WEATHER_ICON: Record<Weather['kind'], string> = {
  sunny: '☀️',
  cloudy: '☁️',
  rain: '🌧️',
  snow: '🌨️',
  fog: '🌫️',
  storm: '⛈️',
};

/** Prognoza na najbliższe dni – im dalej, tym mniej pewna. */
export function Forecast({ days }: { days?: number }) {
  useGameVersion();
  const g = env.game;
  if (!g) return null;
  const s = g.sim;
  const list = forecast({ state: s.state, content: s.content, world: s.world, events: [] }).slice(0, days);
  if (!list.length) return <p class="small muted">Prognoza pojawi się jutro.</p>;
  return (
    <div class="forecast">
      {list.map((f) => {
        const d = tickToDate(f.dayIndex * TICKS_PER_DAY);
        const tomorrow = f.dayIndex === s.state.weather.dayIndex + 1;
        return (
          <div key={f.dayIndex} class="fday" title={`${WEATHER_NAMES[f.kind]}, opad ${f.rainPct}%`}>
            <span class="small muted">
              {tomorrow ? 'jutro' : `${d.day}.${String(d.month).padStart(2, '0')}`}
            </span>
            <span class="ficon">{WEATHER_ICON[f.kind]}</span>
            <b>{f.tempC}°</b>
            <span class={`small ${f.rainPct >= 60 ? 'warn' : 'muted'}`}>💧{f.rainPct}%</span>
          </div>
        );
      })}
    </div>
  );
}
