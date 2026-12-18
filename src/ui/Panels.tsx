import { Fragment } from 'preact';
import { useState } from 'preact/hooks';
import { env, setGfx, ui, type PanelId, useGameVersion } from '../app/store';
import { sound } from '../audio/sound';
import { exportSave, quitToMenu, run, saveNow } from '../app/session';
import { buyPrice, sellPrice, stationFuelPrice } from '../core/systems/market';
import { isBrokenDown } from '../core/systems/breakdowns';
import { capacity } from '../core/systems/buildings';
import { jobLabel, speedUpCost, OP_NAMES } from '../core/systems/jobs';
import { formatClock, formatDate } from '../core/time';
import { fmtAmount, fmtMoney, fmtTicks } from './format';
import { Fleet } from './MachinesUI';
import { FarmShop, MachineDealer } from './FarmShop';
import { PriceChart } from './PriceChart';
import { THEME_NAMES, type Theme } from './theme';
import { Farm, Finance } from './Dashboard';
import { BuildPanel, Capacities } from './BuildPanel';
import { AnimalsPanel } from './AnimalsPanel';
import { WorkersPanel } from './WorkersPanel';
import { BankPanel } from './BankPanel';
import { VillagePanel } from './VillagePanel';
import { SkillsPanel } from './SkillsPanel';
import { Icon, type IconName } from './Icon';
import { FieldsPanel } from './FieldsPanel';
import { HelpPanel } from './HelpPanel';

export const PANELS: { id: PanelId; icon: IconName; name: string; key: string; group: string }[] = [
  { id: 'farm', icon: 'dashboard', name: 'Pulpit', key: 'G', group: 'farm' },
  { id: 'fields', icon: 'fields', name: 'Pola', key: 'E', group: 'farm' },
  { id: 'build', icon: 'build', name: 'Budowa', key: 'B', group: 'farm' },
  { id: 'animals', icon: 'animals', name: 'Zwierzęta', key: 'A', group: 'farm' },
  { id: 'workers', icon: 'workers', name: 'Pracownicy', key: 'P', group: 'farm' },
  { id: 'skills', icon: 'skills', name: 'Rozwój gospodarza', key: 'U', group: 'farm' },
  { id: 'log', icon: 'log', name: 'Dziennik', key: 'D', group: 'farm' },
  { id: 'help', icon: 'help', name: 'Pomoc', key: 'I', group: 'farm' },
  { id: 'machines', icon: 'tractor', name: 'Maszyny', key: 'M', group: 'machines' },
  { id: 'dealer', icon: 'tractor', name: 'Salon maszyn', key: 'C', group: 'machines' },
  { id: 'jobs', icon: 'jobs', name: 'Zadania', key: 'Z', group: 'machines' },
  { id: 'storage', icon: 'storage', name: 'Magazyn', key: 'W', group: 'trade' },
  { id: 'market', icon: 'market', name: 'Skup', key: 'S', group: 'trade' },
  { id: 'shop', icon: 'shop', name: 'Sklep rolniczy', key: 'K', group: 'trade' },
  { id: 'finance', icon: 'finance', name: 'Finanse', key: 'F', group: 'money' },
  { id: 'bank', icon: 'bank', name: 'Bank i dopłaty', key: 'N', group: 'money' },
  { id: 'village', icon: 'village', name: 'Wieś i przetargi', key: 'O', group: 'money' },
];

/** Grupy menu głównego (górny pasek) – każda rozwija podmenu z panelami. */
export const NAV_GROUPS: { id: string; name: string; icon: IconName }[] = [
  { id: 'farm', name: 'Gospodarstwo', icon: 'home' },
  { id: 'machines', name: 'Maszyny', icon: 'tractor' },
  { id: 'trade', name: 'Handel', icon: 'market' },
  { id: 'money', name: 'Finanse', icon: 'coins' },
];

export function Panel() {
  useGameVersion();
  const id = ui.panel.value;
  if (!id || !env.game) return null;
  const title = id === 'settings' ? 'Ustawienia' : PANELS.find((p) => p.id === id)!.name;
  const body = {
    farm: <Farm />,
    fields: <FieldsPanel />,
    help: <HelpPanel />,
    build: <BuildPanel />,
    animals: <AnimalsPanel />,
    workers: <WorkersPanel />,
    bank: <BankPanel />,
    village: <VillagePanel />,
    skills: <SkillsPanel />,
    machines: <Machines />,
    storage: <Storage />,
    market: <Market />,
    shop: <Shop />,
    dealer: <MachineDealer />,
    jobs: <Jobs />,
    finance: <Finance />,
    log: <Log />,
    settings: <Settings />,
  }[id];
  return (
    <section
      class={`panel card ${id === 'dealer' || id === 'machines' || id === 'fields' || id === 'help' ? 'wide' : ''}`}
      key={id}
    >
      <div class="panel-head">
        <span class="panel-ico">
          <Icon name={id === 'settings' ? 'settings' : PANELS.find((p) => p.id === id)!.icon} size={18} />
        </span>
        <h2>{title}</h2>
        <button class="icon" title="Zamknij (Esc)" onClick={() => (ui.panel.value = null)}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <div class="panel-body">{body}</div>
    </section>
  );
}

const sim = () => env.game!.sim;
const pctx = () => ({ state: sim().state, content: sim().content, world: sim().world, events: [] });

function Machines() {
  return <Fleet />;
}

function Storage() {
  const s = sim().state;
  const items = Object.entries(s.inventory).filter(([k, v]) => v > 0 && k !== 'diesel');
  return (
    <>
      <Capacities />
      <FuelTank />
      {items.length ? <StorageTable items={items} /> : <p class="empty">Magazyn jest pusty.</p>}
    </>
  );
}

function FuelTank() {
  const s = sim().state;
  const tankL = capacity(pctx(), 'fuel');
  const have = s.inventory.diesel ?? 0;
  const pct = tankL > 0 ? Math.min(100, (have / tankL) * 100) : 0;
  return (
    <div class="tank">
      <div class="row">
        <b class="small">⛽ Zbiornik ON</b>
        <span class="small">
          {fmtAmount(have, 'l')} / {fmtAmount(tankL, 'l')}
        </span>
      </div>
      <div class="bar">
        <span style={{ width: `${pct}%`, background: pct < 15 ? 'var(--red)' : undefined }} />
      </div>
      <span class="small muted">
        Cena hurtowa {buyPrice(pctx(), 'diesel').toFixed(2)} zł/l · na stacji{' '}
        {stationFuelPrice(pctx()).toFixed(2)} zł/l (gdy zbiornik pusty)
      </span>
    </div>
  );
}

function StorageTable({ items }: { items: [string, number][] }) {
  const c = sim().content;
  const [sel, setSel] = useState<string | null>(null);
  const selOk = sel && items.some(([k]) => k === sel) ? sel : null;
  return (
    <>
      <table class="table">
        <thead>
          <tr>
            <th>Towar</th>
            <th>Ilość</th>
            <th>Wartość</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {items.map(([k, v]) => {
            const cd = c.commodity(k);
            const price = cd.sellable ? sellPrice(pctx(), k) : cd.basePrice;
            return (
              <Fragment key={k}>
                <tr class={selOk === k ? 'sel' : ''}>
                  <td>{cd.name}</td>
                  <td>{fmtAmount(v, cd.unit)}</td>
                  <td>{cd.sellable ? fmtMoney(v * price) : <span class="muted">materiał</span>}</td>
                  <td>
                    {cd.sellable && (
                      <button
                        class={`small ${selOk === k ? 'primary' : ''}`}
                        title="Wybierz ilość do sprzedaży"
                        onClick={() => setSel(selOk === k ? null : k)}
                      >
                        Sprzedaj…
                      </button>
                    )}
                  </td>
                </tr>
                {selOk === k && (
                  <tr class="expand">
                    <td colSpan={4}>
                      <SellBox commodity={k} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

function Market() {
  const s = sim().state,
    c = sim().content;
  const [sel, setSel] = useState<string | null>(null);
  const sellable = c.commodities.filter((x) => x.sellable);
  const toggle = (id: string) => setSel(sel === id ? null : id);
  return (
    <>
      <p class="small muted">
        Ceny zmieniają się codziennie; w żniwa spadają. Kliknij towar, aby zobaczyć wykres z 2 lat i sprzedać.
      </p>
      <table class="table">
        <thead>
          <tr>
            <th>Towar</th>
            <th>Cena</th>
            <th>Masz</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {sellable.map((cd) => {
            const have = s.inventory[cd.id] ?? 0;
            const h = s.market.history[cd.id] ?? [];
            const wk = h.length > 8 ? h[h.length - 8]![1] : (h[0]?.[1] ?? 0);
            const p = s.market.prices[cd.id] ?? cd.basePrice;
            const tr = p > wk * 1.005 ? '▲' : p < wk * 0.995 ? '▼' : '•';
            return (
              <Fragment key={cd.id}>
                <tr class={`click ${sel === cd.id ? 'sel' : ''}`} onClick={() => toggle(cd.id)}>
                  <td>{cd.name}</td>
                  <td>
                    {fmtMoney(sellPrice(pctx(), cd.id))}/{cd.unit}{' '}
                    <span class={tr === '▲' ? 'green' : tr === '▼' ? 'red' : 'muted'}>{tr}</span>
                  </td>
                  <td>{have ? fmtAmount(have, cd.unit) : '–'}</td>
                  <td>
                    {have > 0 && (
                      <button
                        class={`small ${sel === cd.id ? 'primary' : ''}`}
                        title="Wybierz ilość do sprzedaży"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggle(cd.id);
                        }}
                      >
                        Sprzedaj…
                      </button>
                    )}
                  </td>
                </tr>
                {sel === cd.id && (
                  <tr class="expand">
                    <td colSpan={4}>
                      <MarketDetail commodity={cd.id} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

/** Rozwinięcie towaru w Skupie: sprzedaż części zapasu i wykres cen. */
function MarketDetail({ commodity }: { commodity: string }) {
  const s = sim().state;
  const cd = sim().content.commodity(commodity);
  const hist = s.market.history[commodity] ?? [];
  const prev = hist.length > 8 ? hist[hist.length - 8]![1] : (hist[0]?.[1] ?? 0);
  return (
    <>
      <SellBox commodity={commodity} />
      <p class="small">
        <b>{cd.name}</b> – {fmtMoney(sellPrice(pctx(), commodity))}/{cd.unit}{' '}
        <span class="muted">(tydzień temu {fmtMoney(prev)})</span>
      </p>
      <PriceChart data={hist} />
    </>
  );
}

/** Sprzedaż części zapasu: ilość wpisana, suwakiem albo szybkim procentem. */
function SellBox({ commodity }: { commodity: string }) {
  const s = sim().state;
  const cd = sim().content.commodity(commodity);
  const have = s.inventory[commodity] ?? 0;
  const step = cd.unit === 't' ? 0.1 : 1;
  const round = (x: number) => Math.round(x / step) * step;
  const [amount, setAmount] = useState(have);
  if (!(have > 0)) return null;
  const amt = Math.max(0, Math.min(have, amount));
  const price = sellPrice(pctx(), commodity);
  const set = (x: number) => setAmount(Math.max(0, Math.min(have, round(x))));
  return (
    <div class="sellbox notice">
      <div class="row">
        <b class="small">
          Sprzedaj: {cd.name.toLowerCase()} · masz {fmtAmount(have, cd.unit)}
        </b>
        <span class="small">
          {fmtAmount(amt, cd.unit)} × {fmtMoney(price)} = <b>{fmtMoney(amt * price)}</b>
        </span>
      </div>
      <div class="row">
        <input
          type="range"
          min="0"
          max={have}
          step={step}
          value={amt}
          aria-label="Ilość do sprzedaży"
          onInput={(e) => set(+(e.target as HTMLInputElement).value)}
        />
        <input
          type="number"
          min="0"
          max={have}
          step={step}
          value={+amt.toFixed(1)}
          style={{ width: '90px' }}
          aria-label={`Ilość (${cd.unit})`}
          onInput={(e) => set(+(e.target as HTMLInputElement).value)}
        />
        <span class="small muted">{cd.unit}</span>
      </div>
      <div class="actions">
        {[0.25, 0.5, 0.75].map((k) => (
          <button key={k} class="small" onClick={() => set(have * k)}>
            {k * 100}%
          </button>
        ))}
        <button class="small" onClick={() => setAmount(have)}>
          Wszystko
        </button>
        <button
          class="small primary"
          disabled={!(amt > 0)}
          onClick={() => {
            // „Wszystko” sprzedaje dokładny zapas (bez zaokrąglenia), reszta – wybraną ilość
            if (run({ type: 'SellCommodity', commodity, amount: amt >= have - 1e-9 ? have : amt }))
              setAmount(0);
          }}
        >
          Sprzedaj {fmtAmount(amt, cd.unit)}
        </button>
      </div>
    </div>
  );
}

function Shop() {
  return <FarmShop />;
}

export function Jobs({ compact = false }: { compact?: boolean }) {
  useGameVersion();
  const g = env.game;
  if (!g) return null;
  const s = g.sim.state;
  const ctx = { state: s, content: g.sim.content, world: g.sim.world, events: [] };
  if (!s.jobs.length)
    return compact ? null : (
      <p class="empty">Brak zadań. Kliknij swoją działkę na mapie, aby wysłać zestaw.</p>
    );
  return (
    <div class={compact ? 'jobsbar' : ''}>
      {s.jobs.map((j) => {
        const queued = j.start > s.clock.tick;
        const k = Math.max(0, (s.clock.tick - j.start) / Math.max(1, j.end - j.start));
        const phase = j.phases.find((p) => s.clock.tick < p.end)?.type ?? 'return';
        const phaseName = queued
          ? `w kolejce, start za ${fmtTicks(j.start - s.clock.tick)}`
          : j.data.kind === 'construction'
            ? 'budowa'
            : isBrokenDown(j, s.clock.tick)
              ? '🔧 awaria – czeka na mechanika'
              : { travel: 'dojazd', work: 'praca', return: 'powrót', wait: 'w drodze' }[phase];
        const cost = speedUpCost(ctx, j);
        return (
          <div key={j.id} class="job">
            <div class="row">
              <b class="small">{jobLabel(ctx, j)}</b>
              <span class="small muted">
                {phaseName} · zostało {fmtTicks(j.end - s.clock.tick)}
              </span>
            </div>
            <div class="bar">
              <span style={{ width: `${Math.round(k * 100)}%` }} />
            </div>
            <div class="actions">
              <button
                class="small"
                title="Płatne przyspieszenie"
                onClick={() => run({ type: 'SpeedUpJob', jobId: j.id })}
              >
                ⚡ {fmtMoney(cost)}
              </button>
              {j.data.kind === 'field' && phase === 'travel' && (
                <button class="small danger" onClick={() => run({ type: 'CancelJob', jobId: j.id })}>
                  Anuluj
                </button>
              )}
              {j.data.kind === 'field' && (
                <button
                  class="small"
                  onClick={() => {
                    const id = (j.data as { parcelId: string }).parcelId;
                    ui.selected.value = id;
                    g.renderer?.select(id);
                    g.renderer?.focus(g.sim.world.parcel(id).centroid);
                  }}
                >
                  Pokaż
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Log() {
  const s = sim().state;
  return (
    <ul class="log">
      {s.log.slice(0, 80).map((l, i) => (
        <li key={i} class={l.kind}>
          <span class="small muted">
            {formatDate(l.tick)} {formatClock(l.tick)}
          </span>{' '}
          {l.text}
        </li>
      ))}
    </ul>
  );
}

function Settings() {
  const s = sim().state;
  const [name, setName] = useState(s.meta.farmName);
  const gfx = ui.gfx.value;
  const [vol, setVol] = useState(sound.volume);
  const [muted, setMuted] = useState(sound.muted);
  return (
    <>
      <p class="small muted">
        Poziom trudności: <b>{sim().content.balance.difficulty[s.meta.difficulty].name}</b>
        {s.meta.mode === 'god' ? ' · tryb boga' : ''}
      </p>
      <label class="field">
        <span>Nazwa gospodarstwa</span>
        <div class="row">
          <input value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
          <button onClick={() => run({ type: 'RenameFarm', name })}>Zmień</button>
        </div>
      </label>
      <h3>Dźwięk</h3>
      <div class="row">
        <input
          type="range"
          min="0"
          max="100"
          value={Math.round(vol * 100)}
          aria-label="Głośność"
          onInput={(e) => {
            const v = +(e.target as HTMLInputElement).value / 100;
            setVol(v);
            sound.unlock();
            sound.setVolume(v);
          }}
        />
        <span class="small">{Math.round(vol * 100)}%</span>
        <button
          class={muted ? 'primary small' : 'small'}
          onClick={() => {
            sound.unlock();
            sound.setVolume(vol, !muted);
            setMuted(!muted);
          }}
        >
          {muted ? '🔇 Wyciszony' : '🔊 Wycisz'}
        </button>
        <button class="small" onClick={() => (sound.unlock(), sound.play('coin'))}>
          Test
        </button>
      </div>
      <h3>Grafika</h3>
      <label class="check">
        <input
          type="checkbox"
          checked={gfx.particles}
          onChange={(e) => setGfx({ particles: (e.target as HTMLInputElement).checked })}
        />{' '}
        Pogoda (deszcz, śnieg, mgła, burza)
      </label>
      <label class="check">
        <input
          type="checkbox"
          checked={gfx.textures}
          onChange={(e) => setGfx({ textures: (e.target as HTMLInputElement).checked })}
        />{' '}
        Tekstury pól (bruzdy, rzędy, wały) – wyłącz na słabszym komputerze
      </label>
      <label class="check">
        <input
          type="checkbox"
          checked={gfx.hiRes}
          onChange={(e) => setGfx({ hiRes: (e.target as HTMLInputElement).checked })}
        />{' '}
        Wysoka rozdzielczość mapy (ostrzej na ekranach HiDPI) – wyłącz, gdy mapa przycina
      </label>
      <h3>Samouczek</h3>
      <button class="small" onClick={() => run({ type: 'SetTutorial', step: 0 })}>
        Pokaż samouczek od początku
      </button>
      <h3>Kolorystyka</h3>
      <div class="actions">
        {(Object.keys(THEME_NAMES) as Theme[]).map((t) => (
          <button
            key={t}
            class={s.settings.theme === t ? 'primary' : ''}
            onClick={() => {
              run({ type: 'SetTheme', theme: t });
              document.documentElement.dataset.theme = t;
            }}
          >
            {THEME_NAMES[t]}
          </button>
        ))}
      </div>
      <h3>Nazwy maszyn</h3>
      <div class="actions">
        <button
          class={s.settings.nameSet === 'real' ? 'primary' : ''}
          onClick={() => {
            run({ type: 'SetNameSet', nameSet: 'real' });
            sim().content.setNameSet('real');
          }}
        >
          Prawdziwe marki
        </button>
        <button
          class={s.settings.nameSet === 'fictional' ? 'primary' : ''}
          onClick={() => {
            run({ type: 'SetNameSet', nameSet: 'fictional' });
            sim().content.setNameSet('fictional');
          }}
        >
          Fikcyjne
        </button>
      </div>
      <h3>Zapis</h3>
      <div class="actions">
        <button onClick={() => saveNow()}>💾 Zapisz teraz</button>
        <button onClick={exportSave}>⤓ Eksportuj do pliku</button>
        <button class="danger" onClick={() => quitToMenu()}>
          Wyjdź do menu
        </button>
      </div>
      <p class="small muted">
        Autozapis co minutę i przy zamknięciu karty. Skróty: Spacja – pauza, 1–5 – prędkość, H – siedlisko, L
        – warstwa, +/− – zoom, Esc – zamknij.
      </p>
      <p class="small muted">Operacje: {Object.values(OP_NAMES).join(', ')}.</p>
    </>
  );
}
