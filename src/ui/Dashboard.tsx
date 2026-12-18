import { useState } from 'preact/hooks';
import { env, ui } from '../app/store';
import type { Simulation } from '../core';
import { fieldOpBlocker } from '../core/commands';
import { netWorth } from '../core/systems/economy';
import { capacity } from '../core/systems/buildings';
import { dailyNeed, feedStock, laborFactor } from '../core/systems/animals';
import { currentClaim, farmedParcels, inSubsidyWindow } from '../core/systems/bank';
import { knownPh, soilTestValid } from '../core/systems/agronomy';
import { freePoints } from '../core/systems/skills';
import { STAGE_NAMES } from '../core/systems/crops';
import { formatDate, inWindow, MONTH_NAMES_GEN, tickToDate, TICKS_PER_DAY } from '../core/time';
import { LineChart, MonthBars } from './Charts';
import { fmtHa, fmtMoney } from './format';
import { Forecast } from './Forecast';
import { forecast } from '../core/systems/weather';

const sim = () => env.game!.sim;
const ctxOf = (s: Simulation) => ({ state: s.state, content: s.content, world: s.world, events: [] });
const dayLabel = (day: number) => formatDate(day * TICKS_PER_DAY).replace(/ · /, ' ');

function focus(id: string) {
  const w = sim().world;
  ui.selected.value = id;
  env.game!.renderer?.select(id);
  env.game!.renderer?.focus(w.parcel(id).centroid, 2);
}

interface Todo {
  ico: string;
  text: string;
  parcelId?: string;
  urgent?: boolean;
}

/** Lista „co teraz zrobić” wyliczana ze stanu gry (nic nie zapisuje). */
function todos(s: Simulation): Todo[] {
  const ctx = ctxOf(s);
  const st = s.state;
  const out: Todo[] = [];
  const doy = tickToDate(st.clock.tick).dayOfYear;
  const sowNow = s.content.crops.filter(
    (c) => c.id !== 'grass' && inWindow(doy, c.sowWindow[0], c.sowWindow[1]),
  );
  for (const [id, p] of Object.entries(st.parcels)) {
    if (p.owner !== 'player' || p.busyJobId) continue;
    const wp = s.world.parcel(id);
    const nr = wp.nr;
    if (p.lease && p.lease.untilTick - st.clock.tick < 30 * TICKS_PER_DAY)
      out.push({
        ico: '⏳',
        text: `Dzierżawa ${nr} kończy się ${formatDate(p.lease.untilTick)}`,
        parcelId: id,
        urgent: true,
      });
    if (wp.landUse === 'meadow') {
      const md = p.meadow;
      if (!md) continue;
      if (md.bales?.commodity === 'haylage' && !md.bales.wrapped)
        out.push({
          ico: '◎',
          text: `Owiń bele na łące ${nr} – nieowinięte gniją`,
          parcelId: id,
          urgent: true,
        });
      else if (md.bales) out.push({ ico: '🚜', text: `Zwieź bele z łąki ${nr}`, parcelId: id });
      else if (md.swath && md.swath.stage === 'raked' && md.swath.moisture <= 0.65)
        out.push({
          ico: '▣',
          text: `Łąka ${nr}: ${md.swath.moisture <= 0.22 ? 'siano suche – prasuj' : 'podsuszone – można prasować na sianokiszonkę'}`,
          parcelId: id,
        });
      else if (md.swath && md.swath.stage !== 'raked' && md.swath.moisture <= 0.3)
        out.push({ ico: '〽', text: `Łąka ${nr}: pokos przesechł – zgrab w wały`, parcelId: id });
      else if (!md.swath && md.grassTph >= 2.5)
        out.push({ ico: '✂', text: `Łąka ${nr} gotowa do koszenia`, parcelId: id });
      continue;
    }
    if (wp.landUse !== 'arable') continue;
    const c = p.crop;
    if (c && c.stage >= 5) {
      out.push({
        ico: '🌾',
        text: `Zbierz: ${s.content.crop(c.cropId).name.toLowerCase()} z działki ${nr}`,
        parcelId: id,
        urgent: true,
      });
    } else if (c && !c.fertilized && !fieldOpBlocker(ctx, id, 'fertilize') && c.stage <= 3) {
      out.push({
        ico: '🧪',
        text: `Nawieź działkę ${nr} (${STAGE_NAMES[c.stage]?.toLowerCase()})`,
        parcelId: id,
      });
    } else if (!c && sowNow.length && !fieldOpBlocker(ctx, id, 'sow')) {
      out.push({
        ico: '🌱',
        text: `Działka ${nr} gotowa do siewu – teraz: ${sowNow
          .map((x) => x.name.toLowerCase())
          .slice(0, 3)
          .join(', ')}`,
        parcelId: id,
      });
    } else if (!c && sowNow.length && !fieldOpBlocker(ctx, id, 'plough')) {
      out.push({ ico: '⛏', text: `Działka ${nr} czeka na orkę (trwa okres siewu)`, parcelId: id });
    }
  }
  // zwierzęta: pasza, zdrowie, gotowe tuczniki
  const need = dailyNeed(ctx);
  for (const grp of ['grain', 'roughage'] as const)
    if (need[grp] > 0) {
      const days = Math.floor(feedStock(ctx, grp) / need[grp]);
      if (days < 5)
        out.push({
          ico: '🌾',
          text: `Pasza ${grp === 'grain' ? 'treściwa' : 'objętościowa'} starczy na ${days} d – dokup albo odblokuj płody`,
          urgent: days < 2,
        });
    }
  for (const a of s.content.animals) {
    const g = st.animals?.groups[a.id];
    if (!g || g.count <= 0) continue;
    if (g.health < 60)
      out.push({
        ico: '🩺',
        text: `${a.name}: zdrowie ${Math.round(g.health)}% – wezwij weterynarza`,
        urgent: true,
      });
    const ready = (g.batches ?? []).filter((b) => a.fattening && b.weightKg >= a.fattening.readyKg);
    if (ready.length)
      out.push({
        ico: a.icon,
        text: `${a.name}: ${ready.reduce((x, b) => x + b.count, 0)} szt. gotowych do sprzedaży`,
      });
  }
  if (inSubsidyWindow(ctx) && !currentClaim(ctx)) {
    const ha = farmedParcels(ctx).reduce((a, id) => a + s.world.parcel(id).areaHa, 0);
    out.push(
      ha >= s.content.balance.subsidies.minHa
        ? { ico: '📝', text: 'Trwa nabór wniosków o dopłaty – złóż wniosek (Bank i dopłaty)', urgent: true }
        : {
            ico: '📝',
            text: `Dopłaty od ${s.content.balance.subsidies.minHa} ha – masz ${ha.toFixed(2)} ha, powiększ gospodarstwo`,
          },
    );
  }
  {
    const mine = Object.entries(st.parcels).filter(
      ([id, p]) => p.owner === 'player' && ['arable', 'meadow'].includes(s.world.parcel(id).landUse),
    );
    const untested = mine.filter(([id]) => !soilTestValid(ctx, id)).length;
    if (untested > 0)
      out.push({
        ico: '🧪',
        text: `${untested} dz. bez aktualnego badania gleby – nie znasz odczynu (karta działki)`,
      });
    const acid = mine.filter(([id]) => (knownPh(ctx, id) ?? 7) < 5.6).map(([id]) => s.world.parcel(id).nr);
    if (acid.length)
      out.push({ ico: '⚪', text: `Kwaśna gleba (pH < 5,6) – zwapnuj po zbiorze: ${acid.join(', ')}` });
  }
  for (const t of st.village?.tenders ?? [])
    if (t.playerBid === null && s.world.parcel(t.parcelId).distanceToFarmM < 2500)
      out.push({
        ico: '📜',
        text: `Przetarg KOWR: działka ${s.world.parcel(t.parcelId).nr} – oferty do ${formatDate(t.deadlineTick)}`,
        parcelId: t.parcelId,
      });
  if (freePoints(ctx) > 0)
    out.push({ ico: '🎓', text: `Masz ${freePoints(ctx)} pkt do wydania w drzewku rozwoju (panel Rozwój)` });
  if (st.cash < 0)
    out.push({ ico: '🏦', text: 'Konto na minusie – bank nalicza odsetki karne', urgent: true });
  const lf = laborFactor(ctx);
  if (lf < 1)
    out.push({
      ico: '👷',
      text: `Za mało rąk do obsługi zwierząt (${Math.round(lf * 100)}%) – zatrudnij oborowego`,
      urgent: lf < 0.8,
    });
  const tank = st.inventory.diesel ?? 0;
  if (tank < capacity(ctx, 'fuel') * 0.15)
    out.push({
      ico: '⛽',
      text: `Mało paliwa w zbiorniku (${Math.round(tank)} l) – zamów ON w sklepie, na stacji jest drożej`,
    });
  // pokos na łące, a w prognozie deszcz w ciągu 2 dni
  const wet = forecast(ctx)
    .slice(0, 2)
    .find((f) => f.rainPct >= 60);
  if (wet)
    for (const [id, p] of Object.entries(st.parcels))
      if (p.owner === 'player' && p.meadow?.swath)
        out.push({
          ico: '🌧',
          text: `Deszcz w prognozie (${wet.rainPct}%) – pokos na łące ${s.world.parcel(id).nr} zmoknie, pospiesz się`,
          parcelId: id,
          urgent: true,
        });
  for (const m of Object.values(st.machines))
    if (m.condition < 40 && !m.busyJobId)
      out.push({
        ico: '🔧',
        text: `${s.content.machineName(m.defId)} wymaga naprawy (${Math.round(m.condition)}%)`,
      });
  return out.sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent));
}

export function Farm() {
  const s = sim();
  const st = s.state,
    w = s.world;
  const [tab, setTab] = useState<'sale' | 'lease'>('sale');
  const mine = Object.entries(st.parcels).filter(([, p]) => p.owner === 'player');
  const own = mine.filter(([, p]) => !p.lease).reduce((a, [id]) => a + w.parcel(id).areaHa, 0);
  const leased = mine.filter(([, p]) => p.lease).reduce((a, [id]) => a + w.parcel(id).areaHa, 0);
  const worth = netWorth(ctxOf(s));
  const list = todos(s);
  const e = st.economy;
  const lastDay = e.landHistory.at(-1)?.[0] ?? 0;
  const fullYear = (e.landHistory[0]?.[0] ?? lastDay) <= lastDay - 365;
  const ref = fullYear ? e.landHistory.find((h) => h[0] >= lastDay - 365) : null;
  const yoy = ref ? e.landIndex / ref[1] - 1 : e.landIndex - 1; // indeks startowy = 1
  const offers = Object.entries(st.parcels)
    .filter(([, p]) => (tab === 'sale' ? p.forSale : p.leaseOffer > 0))
    .sort((a, b) => w.parcel(a[0]).distanceToFarmM - w.parcel(b[0]).distanceToFarmM);
  return (
    <>
      <div class="stats">
        <div>
          <small>Majątek netto</small>
          <b>{fmtMoney(worth.total)}</b>
        </div>
        <div>
          <small>Gotówka</small>
          <b>{fmtMoney(st.cash)}</b>
        </div>
        <div>
          <small>Ziemia własna</small>
          <b>{fmtHa(own)}</b>
        </div>
        <div>
          <small>Dzierżawa</small>
          <b>{fmtHa(leased)}</b>
        </div>
      </div>
      <p class="small muted">
        Ziemia {fmtMoney(worth.land)} · maszyny {fmtMoney(worth.machines)} · zapasy {fmtMoney(worth.stock)}
        {worth.animals > 0 ? ` · zwierzęta ${fmtMoney(worth.animals)}` : ''}
        {worth.debt > 0 ? ` · kredyty −${fmtMoney(worth.debt)}` : ''}
      </p>
      <h3>Prognoza pogody</h3>
      <Forecast />
      <h3>Do zrobienia</h3>
      {list.length ? (
        <ul class="todo">
          {list.slice(0, 12).map((t) => (
            <li key={t.text} class={t.urgent ? 'urgent' : ''} onClick={() => t.parcelId && focus(t.parcelId)}>
              <span class="ico">{t.ico}</span>
              <span>{t.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p class="small muted">Wszystko zrobione – przewiń czas albo poszukaj nowej ziemi.</p>
      )}
      <h3>Twoje działki ({mine.length})</h3>
      <table class="table">
        <thead>
          <tr>
            <th>Nr</th>
            <th>ha</th>
            <th>Użytek</th>
            <th>Stan</th>
          </tr>
        </thead>
        <tbody>
          {mine.map(([id, p]) => {
            const wp = w.parcel(id);
            const state =
              wp.landUse === 'meadow'
                ? p.meadow?.bales
                  ? 'bele na łące'
                  : p.meadow?.swath
                    ? 'pokos'
                    : `trawa ${(p.meadow?.grassTph ?? 0).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} t/ha`
                : p.crop
                  ? `${s.content.crop(p.crop.cropId).name} (${p.crop.stage}/5)`
                  : p.surface === 'ploughed'
                    ? 'zaorane'
                    : p.surface === 'cultivated'
                      ? 'uprawione'
                      : 'ściernisko';
            return (
              <tr key={id} class="click" onClick={() => focus(id)}>
                <td>
                  {wp.nr}
                  {p.lease && <span class="tag lease"> dz.</span>}
                </td>
                <td>{wp.areaHa.toLocaleString('pl-PL', { maximumFractionDigits: 4 })}</td>
                <td>{wp.landUse === 'meadow' ? 'łąka' : 'pole'}</td>
                <td>
                  {state}
                  {p.busyJobId ? ' ⏳' : ''}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h3>Rynek ziemi</h3>
      <p class="small">
        Koniunktura: indeks <b>{e.landIndex.toLocaleString('pl-PL', { maximumFractionDigits: 3 })}</b>{' '}
        <span class={yoy >= 0 ? 'green' : 'red'}>
          ({yoy >= 0 ? '+' : ''}
          {(yoy * 100).toLocaleString('pl-PL', { maximumFractionDigits: 1 })}%{' '}
          {fullYear ? 'r/r' : 'od początku gry'})
        </span>
        <span class="muted"> · ceny ziemi i czynsze idą za indeksem</span>
      </p>
      <div class="tabs">
        <button class={tab === 'sale' ? 'active small' : 'small'} onClick={() => setTab('sale')}>
          Na sprzedaż ({Object.values(st.parcels).filter((p) => p.forSale).length})
        </button>
        <button class={tab === 'lease' ? 'active small' : 'small'} onClick={() => setTab('lease')}>
          Do dzierżawy ({Object.values(st.parcels).filter((p) => p.leaseOffer > 0).length})
        </button>
      </div>
      <p class="small muted">
        Sąsiedzi Twoich pasów częściej oferują ziemię – scalone pole pracuje się szybciej.
      </p>
      <table class="table">
        <thead>
          <tr>
            <th>Nr</th>
            <th>ha</th>
            <th>Gleba</th>
            <th>{tab === 'sale' ? 'Cena' : 'Czynsz/rok'}</th>
          </tr>
        </thead>
        <tbody>
          {offers.slice(0, 40).map(([id, p]) => {
            const wp = w.parcel(id);
            return (
              <tr key={id} class="click" onClick={() => focus(id)}>
                <td>
                  {wp.nr}
                  {wp.landUse === 'meadow' ? ' 🌿' : ''}
                </td>
                <td>{wp.areaHa.toLocaleString('pl-PL', { maximumFractionDigits: 4 })}</td>
                <td>{wp.soil}</td>
                <td>{fmtMoney(tab === 'sale' ? p.askPrice : p.leaseOffer)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

const CATEGORY_NAMES: Record<string, string> = {
  sale: 'Sprzedaż płodów',
  'purchase-materials': 'Materiały',
  'purchase-machine': 'Maszyny',
  'machine-sell': 'Sprzedaż maszyn',
  wages: 'Pensje i odprawy',
  loan: 'Kredyty (wypłata)',
  'loan-payment': 'Raty kredytów',
  subsidy: 'Dopłaty',
  'soil-test': 'Badania gleby',
  tender: 'Wadia przetargowe',
  consolidation: 'Scalanie (geodeta)',
  processing: 'Przetwórstwo',
  shop: 'Sklep przy gospodarstwie',
  building: 'Budowa',
  maintenance: 'Utrzymanie budynków',
  animals: 'Zwierzęta (zakup, utrzymanie, weterynarz)',
  'land-buy': 'Zakup ziemi',
  'land-sell': 'Sprzedaż ziemi',
  repair: 'Naprawy',
  speedup: 'Przyspieszenia',
  fuel: 'Paliwo',
  interest: 'Odsetki',
  tax: 'Podatek rolny',
  rent: 'Czynsz dzierżawny',
  other: 'Inne',
};

export function Finance() {
  const s = sim();
  const st = s.state;
  const [view, setView] = useState<'charts' | 'table'>('charts');
  const daily = st.economy.daily;
  // miesiące: ostatnie 12 z dziennika operacji (bez kapitału startowego)
  const byMonth = new Map<string, { label: string; income: number; costs: number; key: number }>();
  const byCat = new Map<string, number>();
  for (const e of st.ledger) {
    if (e.category === 'start') continue;
    const d = tickToDate(e.tick);
    const key = d.year * 12 + d.month;
    const m = byMonth.get(String(key)) ?? {
      key,
      label: `${MONTH_NAMES_GEN[d.month - 1]!.slice(0, 3)} ${d.year}`,
      income: 0,
      costs: 0,
    };
    if (e.amount > 0) m.income += e.amount;
    else m.costs -= e.amount;
    byMonth.set(String(key), m);
    byCat.set(e.category, (byCat.get(e.category) ?? 0) + e.amount);
  }
  const months = [...byMonth.values()].sort((a, b) => a.key - b.key).slice(-12);
  const income = [...byCat.values()].filter((v) => v > 0).reduce((a, b) => a + b, 0);
  const costs = [...byCat.values()].filter((v) => v < 0).reduce((a, b) => a + b, 0);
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
      <div class="tabs">
        <button class={view === 'charts' ? 'active small' : 'small'} onClick={() => setView('charts')}>
          Wykresy
        </button>
        <button class={view === 'table' ? 'active small' : 'small'} onClick={() => setView('table')}>
          Tabela
        </button>
      </div>
      {view === 'charts' ? (
        <>
          <h3>Gotówka i majątek netto</h3>
          <LineChart
            series={[
              { name: 'Gotówka', points: daily.map((d) => [d[0], d[1]]) },
              { name: 'Majątek', points: daily.map((d) => [d[0], d[2]]) },
            ]}
            xLabel={dayLabel}
          />
          <h3>Przychody i koszty w miesiącach</h3>
          <MonthBars months={months} />
        </>
      ) : (
        <table class="table">
          <thead>
            <tr>
              <th>Miesiąc</th>
              <th>Przychody</th>
              <th>Koszty</th>
              <th>Wynik</th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.key}>
                <td>{m.label}</td>
                <td>{fmtMoney(m.income)}</td>
                <td>{fmtMoney(m.costs)}</td>
                <td class={m.income - m.costs >= 0 ? 'green' : 'red'}>{fmtMoney(m.income - m.costs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>Według kategorii</h3>
      <table class="table">
        <tbody>
          {[...byCat.entries()]
            .sort((a, b) => a[1] - b[1])
            .map(([k, v]) => (
              <tr key={k}>
                <td>{CATEGORY_NAMES[k] ?? k}</td>
                <td class={v >= 0 ? 'green' : 'red'}>{fmtMoney(v)}</td>
              </tr>
            ))}
        </tbody>
      </table>
      <h3>Ostatnie operacje</h3>
      <table class="table">
        <tbody>
          {st.ledger
            .slice(-25)
            .reverse()
            .map((e, i) => (
              <tr key={i}>
                <td class="small muted">{formatDate(e.tick)}</td>
                <td>{e.note}</td>
                <td class={e.amount >= 0 ? 'green' : 'red'}>{fmtMoney(e.amount)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </>
  );
}
