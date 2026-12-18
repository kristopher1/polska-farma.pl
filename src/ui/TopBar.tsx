import { WEATHER_ICON_NAME, Forecast } from './Forecast';
import { useEffect, useRef, useState } from 'preact/hooks';
import { env, ui, useGameVersion, type PanelId } from '../app/store';
import { saveNow } from '../app/session';
import { formatClock, formatDate, seasonOf, SEASON_NAMES, tickToDate } from '../core/time';
import { WEATHER_NAMES } from '../core/systems/weather';
import { fmtMoney } from './format';
import { Icon, Logo } from './Icon';
import { NAV_GROUPS, PANELS } from './Panels';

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

const openPanel = (id: PanelId) => (ui.panel.value = ui.panel.value === id ? null : id);

/** Menu główne: grupy z rozwijanym podmenu (klik otwiera, najechanie przełącza między grupami). */
function MainNav() {
  const [open, setOpen] = useState<string | null>(null);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(null);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  const current = PANELS.find((p) => p.id === ui.panel.value)?.group;
  return (
    <nav class="mainnav" ref={ref}>
      {NAV_GROUPS.map((g) => (
        <div key={g.id} class="nav-group">
          <button
            class={`nav-btn ${open === g.id ? 'open' : ''} ${current === g.id ? 'current' : ''}`}
            onClick={() => setOpen(open === g.id ? null : g.id)}
            onMouseEnter={() => open && setOpen(g.id)}
          >
            <Icon name={g.icon} />
            <span>{g.name}</span>
            <Icon name="chevron" size={14} class="chev" />
          </button>
          {open === g.id && (
            <div class="submenu">
              {PANELS.filter((p) => p.group === g.id).map((p) => (
                <button
                  key={p.id}
                  class={ui.panel.value === p.id ? 'active' : ''}
                  onClick={() => {
                    openPanel(p.id);
                    setOpen(null);
                  }}
                >
                  <Icon name={p.icon} />
                  <span>{p.name}</span>
                  <kbd>{p.key}</kbd>
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </nav>
  );
}

export function TopBar() {
  useGameVersion();
  const sim = env.game!.sim;
  const s = sim.state;
  const d = tickToDate(s.clock.tick);
  const [wx, setWx] = useState(false);
  return (
    <header class="topbar">
      <div class="brand">
        <Logo />
        <div class="brand-text">
          <b>{s.meta.farmName}</b>
          <small>Polska Farma · {sim.world.world.name}</small>
        </div>
      </div>
      <MainNav />
      <div class="tb-stats">
        <span class="chip" title={SEASON_NAMES[seasonOf(d.month)]}>
          <Icon name="calendar" size={16} />
          <b>{formatDate(s.clock.tick)}</b>
          <span class="clock">{formatClock(s.clock.tick)}</span>
        </span>
        <span class="wx-wrap">
          <button
            class={`chip chip-btn ${wx ? 'open' : ''}`}
            title={`${WEATHER_NAMES[s.weather.kind]} – prognoza`}
            onClick={() => setWx(!wx)}
          >
            <Icon name={WEATHER_ICON_NAME[s.weather.kind]} size={16} />
            <b>{s.weather.tempC.toFixed(0)}°C</b>
            <Icon name="chevron" size={12} class="chev" />
          </button>
          {wx && (
            <div class="wx-pop card" onClick={() => setWx(false)}>
              <b class="small">Prognoza pogody</b>
              <Forecast />
              <span class="small muted">Im dalej, tym mniej pewna.</span>
            </div>
          )}
        </span>
        <span class="chip chip-cash">
          <Icon name="coins" size={16} />
          <CashCounter value={s.cash} />
          <span class="floaters">
            {ui.floaters.value.map((f) => (
              <span key={f.id} class={`floater ${f.good ? 'good' : 'bad'}`}>
                {f.text}
              </span>
            ))}
          </span>
        </span>
      </div>
      <div class="tb-actions">
        <button class="icon-btn" title="Zapisz (Ctrl+S)" onClick={() => saveNow()}>
          <Icon name="save" />
        </button>
        <button
          class={`icon-btn ${ui.panel.value === 'help' ? 'active' : ''}`}
          title="Pomoc (I)"
          onClick={() => openPanel('help')}
        >
          <Icon name="help" />
        </button>
        <button
          class={`icon-btn ${ui.panel.value === 'settings' ? 'active' : ''}`}
          title="Ustawienia"
          onClick={() => openPanel('settings')}
        >
          <Icon name="settings" />
        </button>
      </div>
    </header>
  );
}
