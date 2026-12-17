import { useState } from 'preact/hooks';
import { env, ui, type PanelId, useGameVersion } from '../app/store';
import { exportSave, quitToMenu, run, saveNow } from '../app/session';
import { repairCost } from '../core/commands';
import { jobLabel, speedUpCost, OP_NAMES } from '../core/systems/jobs';
import { formatClock, formatDate } from '../core/time';
import { fmtAmount, fmtHa, fmtMoney, fmtTicks } from './format';
import { MachineIcon } from './MachineIcon';
import { PriceChart } from './PriceChart';
import { THEME_NAMES, type Theme } from './theme';

export const PANELS: { id: PanelId; icon: string; name: string; key: string }[] = [
  { id: 'farm', icon: '▦', name: 'Gospodarstwo', key: 'G' },
  { id: 'machines', icon: '🚜', name: 'Maszyny', key: 'M' },
  { id: 'storage', icon: '▥', name: 'Magazyn', key: 'W' },
  { id: 'market', icon: '⇄', name: 'Skup', key: 'S' },
  { id: 'shop', icon: '🛒', name: 'Sklep', key: 'K' },
  { id: 'jobs', icon: '⏱', name: 'Zadania', key: 'Z' },
  { id: 'finance', icon: '＄', name: 'Finanse', key: 'F' },
  { id: 'log', icon: '☷', name: 'Dziennik', key: 'D' },
];

export function SideNav() {
  return (
    <nav class="sidenav">
      {PANELS.map((p) => (
        <button
          key={p.id}
          class={ui.panel.value === p.id ? 'active' : ''}
          title={`${p.name} (${p.key})`}
          onClick={() => (ui.panel.value = ui.panel.value === p.id ? null : p.id)}
        >
          <i>{p.icon}</i>
          <span>{p.name}</span>
        </button>
      ))}
    </nav>
  );
}

export function Panel() {
  useGameVersion();
  const id = ui.panel.value;
  if (!id || !env.game) return null;
  const title = id === 'settings' ? 'Ustawienia' : PANELS.find((p) => p.id === id)!.name;
  const body = {
    farm: <Farm />,
    machines: <Machines />,
    storage: <Storage />,
    market: <Market />,
    shop: <Shop />,
    jobs: <Jobs />,
    finance: <Finance />,
    log: <Log />,
    settings: <Settings />,
  }[id];
  return (
    <section class="panel card">
      <div class="row">
        <h2>{title}</h2>
        <button class="icon" onClick={() => (ui.panel.value = null)}>
          ✕
        </button>
      </div>
      <div class="panel-body">{body}</div>
    </section>
  );
}

const sim = () => env.game!.sim;

function Farm() {
  const s = sim().state,
    w = sim().world;
  const mine = Object.entries(s.parcels).filter(([, p]) => p.owner === 'player');
  const area = mine.reduce((a, [id]) => a + w.parcel(id).areaHa, 0);
  const forSale = Object.entries(s.parcels).filter(([, p]) => p.forSale);
  const focus = (id: string) => {
    ui.selected.value = id;
    env.game!.renderer?.select(id);
    env.game!.renderer?.focus(w.parcel(id).centroid, 2);
  };
  return (
    <>
      <div class="stats">
        <div>
          <small>Gotówka</small>
          <b>{fmtMoney(s.cash)}</b>
        </div>
        <div>
          <small>Ziemia</small>
          <b>{fmtHa(area)}</b>
        </div>
        <div>
          <small>Działki</small>
          <b>{mine.length}</b>
        </div>
        <div>
          <small>Zadania</small>
          <b>{s.jobs.length}</b>
        </div>
      </div>
      <h3>Twoje działki</h3>
      <table class="table">
        <thead>
          <tr>
            <th>Nr</th>
            <th>ha</th>
            <th>Gleba</th>
            <th>Stan</th>
          </tr>
        </thead>
        <tbody>
          {mine.map(([id, p]) => (
            <tr key={id} class="click" onClick={() => focus(id)}>
              <td>{w.parcel(id).nr}</td>
              <td>{w.parcel(id).areaHa.toFixed(4)}</td>
              <td>{w.parcel(id).soil}</td>
              <td>
                {p.crop
                  ? `${sim().content.crop(p.crop.cropId).name} (faza ${p.crop.stage}/5)`
                  : p.surface === 'ploughed'
                    ? 'zaorane'
                    : p.surface === 'cultivated'
                      ? 'uprawione'
                      : 'ściernisko'}
                {p.busyJobId ? ' ⏳' : ''}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Ziemia na sprzedaż ({forSale.length})</h3>
      <p class="small muted">
        Sąsiedzi Twoich pasów częściej wystawiają ziemię – scalone pole pracuje się szybciej.
      </p>
      <table class="table">
        <thead>
          <tr>
            <th>Nr</th>
            <th>ha</th>
            <th>Gleba</th>
            <th>Cena</th>
          </tr>
        </thead>
        <tbody>
          {forSale
            .sort((a, b) => w.parcel(a[0]).distanceToFarmM - w.parcel(b[0]).distanceToFarmM)
            .slice(0, 40)
            .map(([id, p]) => (
              <tr key={id} class="click" onClick={() => focus(id)}>
                <td>{w.parcel(id).nr}</td>
                <td>{w.parcel(id).areaHa.toFixed(4)}</td>
                <td>{w.parcel(id).soil}</td>
                <td>{fmtMoney(p.askPrice)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </>
  );
}

function Machines() {
  const s = sim().state,
    c = sim().content;
  return (
    <div class="mgrid">
      {Object.values(s.machines).map((m) => {
        const d = c.machine(m.defId);
        const cost = repairCost({ state: s, content: c, world: sim().world, events: [] }, m.id);
        return (
          <div key={m.id} class="mcard">
            <MachineIcon def={d} size={56} />
            <b>{c.machineName(d.id)}</b>
            <span class="small muted">
              {d.powerHp ? `${d.powerHp} KM · ` : ''}
              {d.workWidthM ? `${d.workWidthM} m · ` : ''}
              {d.requiredHp ? `min ${d.requiredHp} KM · ` : ''}
              {d.capacity ? `${d.capacity.amount} ${d.capacity.unit}` : ''}
            </span>
            <div class="bar" title={`Stan techniczny ${Math.round(m.condition)}%`}>
              <span
                style={{ width: `${m.condition}%`, background: m.condition < 40 ? 'var(--red)' : undefined }}
              />
            </div>
            <span class="small">
              {m.busyJobId ? '⏳ w pracy' : '🏚 w garażu'} · {Math.round(m.hours)} mth
            </span>
            {cost > 0 && !m.busyJobId && (
              <button class="small" onClick={() => run({ type: 'RepairMachine', machineId: m.id })}>
                Napraw ({fmtMoney(cost)})
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Storage() {
  const s = sim().state,
    c = sim().content;
  const items = Object.entries(s.inventory).filter(([, v]) => v > 0);
  if (!items.length) return <p class="empty">Magazyn jest pusty.</p>;
  return (
    <table class="table">
      <thead>
        <tr>
          <th>Towar</th>
          <th>Ilość</th>
          <th>Wartość</th>
        </tr>
      </thead>
      <tbody>
        {items.map(([k, v]) => {
          const cd = c.commodity(k);
          const price = s.market.prices[k] ?? cd.basePrice;
          return (
            <tr key={k}>
              <td>{cd.name}</td>
              <td>{fmtAmount(v, cd.unit)}</td>
              <td>{cd.sellable ? fmtMoney(v * price) : <span class="muted">materiał</span>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Market() {
  const s = sim().state,
    c = sim().content;
  const [sel, setSel] = useState('wheat');
  const sellable = c.commodities.filter((x) => x.sellable);
  const hist = s.market.history[sel] ?? [];
  const prev = hist.length > 8 ? hist[hist.length - 8]![1] : (hist[0]?.[1] ?? 0);
  return (
    <>
      <p class="small muted">Ceny zmieniają się codziennie; w żniwa spadają. Wykres: ostatnie 2 lata.</p>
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
              <tr key={cd.id} class={`click ${sel === cd.id ? 'sel' : ''}`} onClick={() => setSel(cd.id)}>
                <td>{cd.name}</td>
                <td>
                  {fmtMoney(p)}/{cd.unit}{' '}
                  <span class={tr === '▲' ? 'green' : tr === '▼' ? 'red' : 'muted'}>{tr}</span>
                </td>
                <td>{have ? fmtAmount(have, cd.unit) : '–'}</td>
                <td>
                  {have > 0 && (
                    <button
                      class="small primary"
                      onClick={(e) => {
                        e.stopPropagation();
                        run({ type: 'SellCommodity', commodity: cd.id, amount: have });
                      }}
                    >
                      Sprzedaj
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h3>
        {c.commodity(sel).name} – {fmtMoney(s.market.prices[sel] ?? 0)}/t{' '}
        <span class="small muted">(tydzień temu {fmtMoney(prev)})</span>
      </h3>
      <PriceChart data={hist} />
    </>
  );
}

function Shop() {
  const s = sim().state,
    c = sim().content;
  const mats = c.commodities.filter((x) => !x.sellable);
  const [qty, setQty] = useState<Record<string, number>>({});
  const defaultQty = (unit: string) => (unit === 'l' ? 10 : unit === 'szt' ? 2 : 100);
  const owned = new Set(Object.values(s.machines).map((m) => m.defId));
  return (
    <>
      <h3>
        Materiały <span class="small muted">· dostawa {c.balance.delivery.materialsHours} h</span>
      </h3>
      <table class="table">
        <tbody>
          {mats.map((m) => {
            const q = qty[m.id] ?? defaultQty(m.unit);
            return (
              <tr key={m.id}>
                <td>
                  {m.name}
                  <br />
                  <span class="small muted">
                    {fmtMoney(m.basePrice)}/{m.unit} · masz {fmtAmount(s.inventory[m.id] ?? 0, m.unit)}
                  </span>
                </td>
                <td>
                  <input
                    type="number"
                    min="1"
                    value={q}
                    style={{ width: '80px' }}
                    onInput={(e) =>
                      setQty({ ...qty, [m.id]: Math.max(0, +(e.target as HTMLInputElement).value) })
                    }
                  />{' '}
                  {m.unit}
                </td>
                <td>
                  <button
                    class="small primary"
                    onClick={() => run({ type: 'OrderMaterials', commodity: m.id, amount: q })}
                  >
                    {fmtMoney(q * m.basePrice)}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h3>
        Maszyny <span class="small muted">· dostawa {c.balance.delivery.machineHours} h</span>
      </h3>
      <div class="mgrid">
        {c.machines.map((d) => (
          <div key={d.id} class="mcard">
            <MachineIcon def={d} size={56} />
            <b>{c.machineName(d.id)}</b>
            <span class="small muted">
              {d.powerHp ? `${d.powerHp} KM` : ''}
              {d.workWidthM ? ` · ${d.workWidthM} m` : ''}
              {d.requiredHp ? ` · min ${d.requiredHp} KM` : ''} ·{' '}
              {d.ageClass === 'old' ? 'klasyk' : d.ageClass === 'mid' ? 'średnia' : 'nowa'}
            </span>
            <button class="small" onClick={() => run({ type: 'BuyMachine', defId: d.id })}>
              {owned.has(d.id) ? 'Kup kolejną' : 'Kup'} · {fmtMoney(d.price)}
            </button>
          </div>
        ))}
      </div>
    </>
  );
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
        const k = (s.clock.tick - j.start) / Math.max(1, j.end - j.start);
        const phase = j.phases.find((p) => s.clock.tick < p.end)?.type ?? 'return';
        const phaseName = { travel: 'dojazd', work: 'praca', return: 'powrót', wait: 'w drodze' }[phase];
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

function Finance() {
  const s = sim().state;
  const by = new Map<string, number>();
  for (const e of s.ledger)
    if (e.category !== 'start') by.set(e.category, (by.get(e.category) ?? 0) + e.amount);
  const names: Record<string, string> = {
    sale: 'Sprzedaż płodów',
    'purchase-materials': 'Materiały',
    'purchase-machine': 'Maszyny',
    'land-buy': 'Zakup ziemi',
    'land-sell': 'Sprzedaż ziemi',
    repair: 'Naprawy',
    speedup: 'Przyspieszenia',
    fuel: 'Paliwo',
    other: 'Inne',
  };
  const income = [...by.values()].filter((v) => v > 0).reduce((a, b) => a + b, 0);
  const costs = [...by.values()].filter((v) => v < 0).reduce((a, b) => a + b, 0);
  return (
    <>
      <div class="stats">
        <div>
          <small>Przychody</small>
          <b class="green">{fmtMoney(income)}</b>
        </div>
        <div>
          <small>Koszty</small>
          <b class="red">{fmtMoney(-costs)}</b>
        </div>
        <div>
          <small>Wynik</small>
          <b>{fmtMoney(income + costs)}</b>
        </div>
      </div>
      <table class="table">
        <tbody>
          {[...by.entries()]
            .sort((a, b) => a[1] - b[1])
            .map(([k, v]) => (
              <tr key={k}>
                <td>{names[k] ?? k}</td>
                <td class={v >= 0 ? 'green' : 'red'}>{fmtMoney(v)}</td>
              </tr>
            ))}
        </tbody>
      </table>
      <h3>Ostatnie operacje</h3>
      <table class="table">
        <tbody>
          {s.ledger
            .slice(-25)
            .reverse()
            .map((e, i) => (
              <tr key={i}>
                <td class="small muted">
                  {formatDate(e.tick)} {formatClock(e.tick)}
                </td>
                <td class="small">{e.note}</td>
                <td class={e.amount >= 0 ? 'green' : 'red'}>{fmtMoney(e.amount)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </>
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
  return (
    <>
      <label class="field">
        <span>Nazwa gospodarstwa</span>
        <div class="row">
          <input value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
          <button onClick={() => run({ type: 'RenameFarm', name })}>Zmień</button>
        </div>
      </label>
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
