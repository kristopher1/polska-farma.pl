import { Forecast, WEATHER_ICON } from './Forecast';
import { useEffect, useRef, useState } from 'preact/hooks';
import { env, ui, useGameVersion } from '../app/store';
import { run, saveNow } from '../app/session';
import {
  formatClock,
  formatDate,
  seasonOf,
  SEASON_NAMES,
  SPEEDS,
  TICKS_PER_DAY,
  tickToDate,
  type Speed,
} from '../core/time';
import { WEATHER_NAMES } from '../core/systems/weather';
import { fmtMoney } from './format';

/** Licznik gotówki z płynną animacją (tween). */
function CashCounter({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = performance.now(),
      a = from.current,
      b = value;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 600);
      const v = a + (b - a) * (1 - Math.pow(1 - k, 3));
      setShown(v);
      from.current = v;
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <b class="money">{fmtMoney(shown)}</b>;
}

export function TopBar() {
  useGameVersion();
  const sim = env.game!.sim;
  const s = sim.state;
  const d = tickToDate(s.clock.tick);
  const [wx, setWx] = useState(false);
  const setSpeed = (speed: Speed) => run({ type: 'SetSpeed', speed });
  const skip = (days: number) => {
    // przewijanie: N dób naprzód, lądujemy o 6:00 rano
    const target = Math.floor((s.clock.tick + days * TICKS_PER_DAY) / TICKS_PER_DAY) * TICKS_PER_DAY + 36;
    sim.advance(target - s.clock.tick);
  };
  return (
    <header class="topbar">
      <div class="tb-left">
        <span class="farm-name">🌾 {s.meta.farmName}</span>
        <span title={SEASON_NAMES[seasonOf(d.month)]}>
          📅 <b>{formatDate(s.clock.tick)}</b> <span class="clock">{formatClock(s.clock.tick)}</span>
        </span>
        <span class="wx-wrap">
          <button
            class="wx"
            title={`${WEATHER_NAMES[s.weather.kind]} – kliknij, aby zobaczyć prognozę`}
            onClick={() => setWx(!wx)}
          >
            {WEATHER_ICON[s.weather.kind]} {s.weather.tempC.toFixed(0)}°C ▾
          </button>
          {wx && (
            <div class="wx-pop card" onClick={() => setWx(false)}>
              <b class="small">Prognoza pogody</b>
              <Forecast />
              <span class="small muted">Im dalej, tym mniej pewna.</span>
            </div>
          )}
        </span>
        <span>
          💰 <CashCounter value={s.cash} />
        </span>
        <div class="floaters">
          {ui.floaters.value.map((f) => (
            <span key={f.id} class={`floater ${f.good ? 'good' : 'bad'}`}>
              {f.text}
            </span>
          ))}
        </div>
      </div>
      <div class="tb-right">
        <div class="speeds" role="group" aria-label="Prędkość gry">
          {SPEEDS.map((sp, i) => (
            <button
              key={sp}
              class={s.clock.speed === sp ? 'active' : ''}
              title={`Skrót: ${i === 0 ? 'Spacja' : i}`}
              onClick={() => setSpeed(sp)}
            >
              {sp === 0 ? '⏸' : `×${sp}`}
            </button>
          ))}
        </div>
        <div class="speeds">
          {[1, 3, 7].map((n) => (
            <button key={n} title={`Przewiń ${n} d.`} onClick={() => skip(n)}>
              +{n} d
            </button>
          ))}
        </div>
        <button title="Zapisz (Ctrl+S)" onClick={() => saveNow()}>
          💾
        </button>
        <button
          title="Menu"
          onClick={() => (ui.panel.value = ui.panel.value === 'settings' ? null : 'settings')}
        >
          ☰
        </button>
      </div>
    </header>
  );
}
