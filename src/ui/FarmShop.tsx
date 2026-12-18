import { useState } from 'preact/hooks';
import { env } from '../app/store';
import { run } from '../app/session';
import { fuelTankFree } from '../core/commands';
import type { CommodityDef } from '../core/content/schema';
import { capacity } from '../core/systems/buildings';
import { buyPrice, stationFuelPrice } from '../core/systems/market';
import { fmtAmount, fmtMoney } from './format';
import { MachineCatalog, UsedMarket } from './MachinesUI';

const sim = () => env.game!.sim;
const pctx = () => ({ state: sim().state, content: sim().content, world: sim().world, events: [] });

/** Działy sklepu rolniczego. */
const SECTIONS: { id: string; name: string; desc: string; match: (c: CommodityDef) => boolean }[] = [
  {
    id: 'seed',
    name: 'Nasiona i sadzeniaki',
    desc: 'Kwalifikowany materiał siewny',
    match: (c) => c.id.startsWith('seed-'),
  },
  {
    id: 'fert',
    name: 'Nawozy i wapno',
    desc: 'Nawożenie mineralne i odkwaszanie gleby',
    match: (c) => c.id === 'fertilizer' || c.id === 'lime',
  },
  { id: 'spray', name: 'Ochrona roślin', desc: 'Środki do opryskiwacza', match: (c) => c.id === 'spray' },
  { id: 'fuel', name: 'Paliwo', desc: 'Dostawa do zbiornika na siedlisku', match: (c) => c.id === 'diesel' },
  {
    id: 'other',
    name: 'Pasze i folia',
    desc: 'Dla zwierząt i do owijania bel',
    match: (c) => c.id === 'feed-mix' || c.id === 'wrap-film',
  },
];

/** Ile hektarów obsłuży dana ilość materiału (dla nasion – wg norm wysiewu upraw). */
function coverage(id: string, amount: number): string | null {
  const c = sim().content;
  if (id.startsWith('seed-')) {
    const crops = c.crops.filter((x) => x.seed === id);
    if (!crops.length) return null;
    const rate = Math.max(...crops.map((x) => x.seedKgPerHa));
    return `norma ${rate} kg/ha · wystarczy na ${(amount / rate).toFixed(2).replace('.', ',')} ha`;
  }
  if (id === 'fertilizer')
    return `ok. 350 kg/ha · wystarczy na ${(amount / 350).toFixed(2).replace('.', ',')} ha`;
  if (id === 'lime') {
    const t = c.balance.agronomy?.limeTPerHa ?? 2;
    return `${t} t/ha · wystarczy na ${(amount / t).toFixed(2).replace('.', ',')} ha`;
  }
  if (id === 'spray') return `ok. 3 l/ha · wystarczy na ${(amount / 3).toFixed(1).replace('.', ',')} ha`;
  return null;
}

const presets = (id: string, unit: string): number[] =>
  id === 'diesel'
    ? [200, 500, 1000]
    : unit === 't'
      ? [1, 2, 5]
      : unit === 'l'
        ? [5, 10, 25]
        : unit === 'szt'
          ? [1, 2, 5]
          : id === 'seed-rapeseed' || id === 'seed-sugar-beet' || id === 'seed-corn'
            ? [5, 10, 25]
            : [100, 250, 500];

function Item({ m }: { m: CommodityDef }) {
  const s = sim().state;
  const p = presets(m.id, m.unit);
  const [q, setQ] = useState(p[1]!);
  const price = buyPrice(pctx(), m.id);
  const total = q * price;
  const have = s.inventory[m.id] ?? 0;
  const cov = coverage(m.id, q);
  const free = m.id === 'diesel' ? Math.max(0, fuelTankFree(pctx())) : Infinity;
  return (
    <div class="shop-item">
      <div class="si-main">
        <div class="si-title">
          <b>{m.name}</b>
          <span class="si-price">
            {price < 10 ? price.toFixed(2).replace('.', ',') : fmtMoney(price).replace(' zł', '')} zł/{m.unit}
            {m.marketPrice && <span class="pill">cena dnia</span>}
          </span>
        </div>
        <div class="si-sub">
          <span class={have > 0 ? '' : 'muted'}>w magazynie: {fmtAmount(have, m.unit)}</span>
          {cov && <span class="muted">{cov}</span>}
          {m.id === 'diesel' && <span class="muted">wolne w zbiorniku: {fmtAmount(free, 'l')}</span>}
        </div>
      </div>
      <div class="si-buy">
        <div class="qty">
          {p.map((v) => (
            <button key={v} class={q === v ? 'active' : ''} onClick={() => setQ(v)}>
              {v}
            </button>
          ))}
          <input
            type="number"
            min="1"
            value={q}
            onInput={(e) => setQ(Math.max(0, +(e.target as HTMLInputElement).value))}
          />
          <span class="unit">{m.unit}</span>
        </div>
        <button
          class="small primary"
          disabled={q <= 0 || total > s.cash || q > free}
          title={
            q > free ? 'Za mało miejsca w zbiorniku' : total > s.cash ? 'Za mało gotówki' : 'Zamów dostawę'
          }
          onClick={() => run({ type: 'OrderMaterials', commodity: m.id, amount: q })}
        >
          Kup · {fmtMoney(total)}
        </button>
      </div>
    </div>
  );
}

/** Sklep rolniczy: nasiona, nawozy, środki ochrony, paliwo, pasze. */
export function FarmShop() {
  const s = sim().state,
    c = sim().content;
  const mats = c.commodities.filter((x) => !x.sellable && !x.produced);
  const [sec, setSec] = useState('seed');
  const section = SECTIONS.find((x) => x.id === sec)!;
  const list = mats.filter(section.match);
  const tankL = capacity(pctx(), 'fuel');
  const fuel = s.inventory.diesel ?? 0;
  return (
    <>
      <div class="seg">
        {SECTIONS.map((x) => (
          <button key={x.id} class={x.id === sec ? 'active' : ''} onClick={() => setSec(x.id)}>
            {x.name}
            <small>{mats.filter(x.match).length}</small>
          </button>
        ))}
      </div>
      <p class="tiny muted">
        {section.desc} · dostawa {c.balance.delivery.materialsHours} h
      </p>
      {sec === 'fuel' && (
        <div class="tank card-lite">
          <div class="row">
            <b class="small">Zbiornik ON na siedlisku</b>
            <span class="small">
              {fmtAmount(fuel, 'l')} / {fmtAmount(tankL, 'l')}
            </span>
          </div>
          <div class="bar">
            <span style={{ width: `${tankL > 0 ? Math.min(100, (fuel / tankL) * 100) : 0}%` }} />
          </div>
          <span class="tiny muted">
            Gdy zbiornik jest pusty, maszyny tankują na stacji po{' '}
            {stationFuelPrice(pctx()).toFixed(2).replace('.', ',')} zł/l.
          </span>
        </div>
      )}
      <div class="shop-list">
        {list.map((m) => (
          <Item key={m.id} m={m} />
        ))}
      </div>
    </>
  );
}

/** Salon maszyn: katalog nowych i giełda używanych. */
export function MachineDealer() {
  const s = sim().state,
    c = sim().content;
  const [tab, setTab] = useState<'new' | 'used'>('new');
  return (
    <>
      <div class="tabbar">
        <button class={tab === 'new' ? 'active' : ''} onClick={() => setTab('new')}>
          Nowe maszyny <small>{c.machines.length}</small>
        </button>
        <button class={tab === 'used' ? 'active' : ''} onClick={() => setTab('used')}>
          Giełda używanych <small>{(s.usedMachines ?? []).length}</small>
        </button>
      </div>
      {tab === 'new' ? <MachineCatalog /> : <UsedMarket />}
    </>
  );
}
