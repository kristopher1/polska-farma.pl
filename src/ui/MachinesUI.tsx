import { useState } from 'preact/hooks';
import { env } from '../app/store';
import { run } from '../app/session';
import { repairCost } from '../core/commands';
import type { MachineDef } from '../core/content/schema';
import { breakdownRate } from '../core/systems/breakdowns';
import { machinesUnderRoof } from '../core/systems/buildings';
import { machineValue } from '../core/systems/economy';
import { dealerOffer } from '../core/systems/usedMarket';
import { formatDate } from '../core/time';
import { fmtMoney } from './format';
import { MachineIcon } from './MachineIcon';

const sim = () => env.game!.sim;
const pctx = () => ({ state: sim().state, content: sim().content, world: sim().world, events: [] });

/** Grupy katalogu: kategorie maszyn zebrane tak, jak szuka ich rolnik. */
export const MACHINE_GROUPS: { id: string; name: string; match: (d: MachineDef) => boolean }[] = [
  { id: 'tractor', name: 'Ciągniki', match: (d) => d.category === 'tractor' },
  { id: 'combine', name: 'Kombajny', match: (d) => d.category === 'combine' },
  { id: 'soil', name: 'Uprawa gleby', match: (d) => d.category === 'plough' || d.category === 'cultivator' },
  {
    id: 'sow',
    name: 'Siew i ochrona',
    match: (d) =>
      d.category === 'seeder' ||
      d.category === 'sprayer' ||
      (d.category === 'spreader' && !d.operations.includes('manure')),
  },
  {
    id: 'grass',
    name: 'Zielonki',
    match: (d) => ['mower', 'tedder', 'rake', 'baler', 'wrapper'].includes(d.category),
  },
  {
    id: 'transport',
    name: 'Transport i obornik',
    match: (d) =>
      d.category === 'trailer' ||
      d.category === 'loader' ||
      d.operations.includes('manure') ||
      d.category === 'other',
  },
];

const CAT_NAMES: Record<MachineDef['category'], string> = {
  tractor: 'ciągnik',
  plough: 'pług',
  cultivator: 'agregat / brona',
  seeder: 'siewnik',
  spreader: 'rozsiewacz',
  sprayer: 'opryskiwacz',
  combine: 'kombajn',
  trailer: 'przyczepa',
  loader: 'ładowacz',
  mower: 'kosiarka',
  tedder: 'przetrząsacz',
  rake: 'zgrabiarka',
  baler: 'prasa',
  wrapper: 'owijarka',
  other: 'inne',
};

export const TIER_NAMES: Record<MachineDef['tier'], string> = {
  'pl-classic': 'Polska',
  eastern: 'Blok wschodni',
  'western-old': 'Zachód – starsze',
  'western-new': 'Zachód – nowe',
};

const catName = (d: MachineDef) =>
  d.operations.includes('manure') ? 'rozrzutnik obornika' : CAT_NAMES[d.category];

/** Wydajność polowa w ha/h (szerokość × prędkość × sprawność ~75%). */
function haPerHour(d: MachineDef): number | null {
  return d.workWidthM && d.workSpeedKmh ? d.workWidthM * d.workSpeedKmh * 0.1 * 0.75 : null;
}

/** Najważniejsze parametry jako „chipy”. */
function Specs({ d }: { d: MachineDef }) {
  const ha = haPerHour(d);
  const items: string[] = [];
  if (d.powerHp) items.push(`${d.powerHp} KM`);
  if (d.workWidthM) items.push(`${String(d.workWidthM).replace('.', ',')} m`);
  if (d.capacity) items.push(`${d.capacity.amount.toLocaleString('pl-PL')} ${d.capacity.unit}`);
  if (ha) items.push(`≈ ${ha.toFixed(1).replace('.', ',')} ha/h`);
  if (d.category === 'tractor' && d.roadSpeedKmh) items.push(`${d.roadSpeedKmh} km/h`);
  if (d.fuelLph) items.push(`${String(d.fuelLph).replace('.', ',')} l/h`);
  if (d.baleKind) items.push(d.baleKind === 'round' ? 'bele okrągłe' : 'kostki');
  return (
    <div class="specs">
      {items.map((t) => (
        <span key={t}>{t}</span>
      ))}
    </div>
  );
}

/** Czy gracz ma ciągnik, który uciągnie maszynę. */
function HpFit({ d, maxHp }: { d: MachineDef; maxHp: number }) {
  if (!d.requiredHp || d.selfPropelled || d.category === 'tractor') return null;
  const ok = maxHp >= d.requiredHp;
  return (
    <span
      class={`fit ${ok ? 'ok' : 'no'}`}
      title={ok ? 'Masz ciągnik o wystarczającej mocy' : `Twój najmocniejszy ciągnik: ${maxHp} KM`}
    >
      {ok ? '✓' : '!'} wymaga {d.requiredHp} KM
    </span>
  );
}

const maxTractorHp = () => {
  const s = sim().state,
    c = sim().content;
  let hp = 0;
  for (const m of Object.values(s.machines)) {
    const d = c.machine(m.defId);
    if (d.category === 'tractor') hp = Math.max(hp, d.powerHp ?? 0);
  }
  return hp;
};

type Sort = 'price-asc' | 'price-desc' | 'power' | 'name';

/** Katalog nowych maszyn: grupy, filtry marki i epoki, sortowanie, zgodność z ciągnikami. */
export function MachineCatalog() {
  const s = sim().state,
    c = sim().content;
  const [group, setGroup] = useState('tractor');
  const [brand, setBrand] = useState('');
  const [tier, setTier] = useState('');
  const [sort, setSort] = useState<Sort>('price-asc');
  const [afford, setAfford] = useState(false);
  const g = MACHINE_GROUPS.find((x) => x.id === group)!;
  const inGroup = c.machines.filter(g.match);
  const brands = [...new Set(inGroup.map((d) => c.brandModel(d.id).brand))].sort((a, b) =>
    a.localeCompare(b, 'pl'),
  );
  const owned = new Map<string, number>();
  for (const m of Object.values(s.machines)) owned.set(m.defId, (owned.get(m.defId) ?? 0) + 1);
  const maxHp = maxTractorHp();
  const power = (d: MachineDef) => d.powerHp ?? d.workWidthM ?? d.capacity?.amount ?? 0;
  const list = inGroup
    .filter((d) => !brand || c.brandModel(d.id).brand === brand)
    .filter((d) => !tier || d.tier === tier)
    .filter((d) => !afford || d.price <= s.cash)
    .sort((a, b) =>
      sort === 'price-asc'
        ? a.price - b.price
        : sort === 'price-desc'
          ? b.price - a.price
          : sort === 'power'
            ? power(b) - power(a)
            : c.machineName(a.id).localeCompare(c.machineName(b.id), 'pl'),
    );
  return (
    <div class="catalog">
      <div class="seg">
        {MACHINE_GROUPS.map((x) => (
          <button
            key={x.id}
            class={x.id === group ? 'active' : ''}
            onClick={() => {
              setGroup(x.id);
              setBrand('');
            }}
          >
            {x.name}
            <small>{c.machines.filter(x.match).length}</small>
          </button>
        ))}
      </div>
      <div class="filters">
        <select value={brand} onChange={(e) => setBrand((e.target as HTMLSelectElement).value)}>
          <option value="">Wszystkie marki</option>
          {brands.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
        <select value={tier} onChange={(e) => setTier((e.target as HTMLSelectElement).value)}>
          <option value="">Każda epoka</option>
          {Object.entries(TIER_NAMES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select value={sort} onChange={(e) => setSort((e.target as HTMLSelectElement).value as Sort)}>
          <option value="price-asc">Cena: od najtańszych</option>
          <option value="price-desc">Cena: od najdroższych</option>
          <option value="power">Moc / szerokość</option>
          <option value="name">Nazwa A–Z</option>
        </select>
        <label class="check">
          <input type="checkbox" checked={afford} onChange={() => setAfford(!afford)} /> Na moją kieszeń
        </label>
      </div>
      <p class="tiny muted">
        {list.length} z {inGroup.length} · dostawa {c.balance.delivery.machineHours} h
        {group !== 'tractor' && group !== 'combine' ? ` · Twój najmocniejszy ciągnik: ${maxHp} KM` : ''}
      </p>
      {list.length ? (
        <div class="mlist">
          {list.map((d) => {
            const { brand: b, model } = c.brandModel(d.id);
            const n = owned.get(d.id) ?? 0;
            const short = s.cash < d.price;
            return (
              <div key={d.id} class="mrow">
                <div class="mrow-ico">
                  <MachineIcon def={d} size={64} />
                </div>
                <div class="mrow-main">
                  <div class="mrow-title">
                    <span class="brand">{b}</span> <b>{model}</b>
                    {n > 0 && <span class="pill own">masz {n}</span>}
                  </div>
                  <div class="mrow-sub">
                    <span class={`pill tier-${d.tier}`}>{TIER_NAMES[d.tier]}</span>
                    <span class="muted">{catName(d)}</span>
                    <HpFit d={d} maxHp={maxHp} />
                  </div>
                  <Specs d={d} />
                </div>
                <div class="mrow-buy">
                  <b class="price">{fmtMoney(d.price)}</b>
                  <button
                    class={`small ${short ? '' : 'primary'}`}
                    disabled={short}
                    title={short ? `Brakuje ${fmtMoney(d.price - s.cash)}` : 'Kup nową maszynę'}
                    onClick={() => run({ type: 'BuyMachine', defId: d.id })}
                  >
                    {n > 0 ? 'Kup kolejną' : 'Kup'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p class="empty">Brak maszyn dla wybranych filtrów.</p>
      )}
    </div>
  );
}

function Condition({ value }: { value: number }) {
  const cls = value < 40 ? 'bad' : value < 70 ? 'mid' : 'good';
  return (
    <div class={`cond ${cls}`} title={`Stan techniczny ${Math.round(value)}%`}>
      <div class="bar">
        <span style={{ width: `${value}%` }} />
      </div>
      <b>{Math.round(value)}%</b>
    </div>
  );
}

/** Park maszyn gracza: podsumowanie i maszyny pogrupowane jak w katalogu. */
export function Fleet() {
  const s = sim().state,
    c = sim().content;
  const roof = machinesUnderRoof(pctx());
  const all = Object.values(s.machines);
  if (!all.length) return <p class="empty">Nie masz jeszcze maszyn – kup pierwsze w Salonie maszyn (C).</p>;
  const value = all.reduce((a, m) => a + machineValue(pctx(), m.id), 0);
  const busy = all.filter((m) => m.busyJobId).length;
  const worn = all.filter((m) => m.condition < 40).length;
  return (
    <>
      <div class="stats">
        <div>
          <small>Maszyny</small>
          <b>{all.length}</b>
        </div>
        <div>
          <small>Wartość parku</small>
          <b>{fmtMoney(value)}</b>
        </div>
        <div>
          <small>W pracy</small>
          <b>{busy}</b>
        </div>
        <div>
          <small>Do naprawy</small>
          <b class={worn ? 'warn' : ''}>{worn}</b>
        </div>
      </div>
      {MACHINE_GROUPS.map((g) => {
        const ms = all.filter((m) => g.match(c.machine(m.defId)));
        if (!ms.length) return null;
        return (
          <section key={g.id}>
            <h3>
              {g.name} <span class="count">{ms.length}</span>
            </h3>
            <div class="mlist">
              {ms.map((m) => {
                const d = c.machine(m.defId);
                const { brand, model } = c.brandModel(d.id);
                const cost = repairCost(pctx(), m.id);
                const risk10 = 1 - Math.exp(-breakdownRate(pctx(), m) * 10);
                const offer = dealerOffer(pctx(), m.id);
                return (
                  <div key={m.id} class="mrow">
                    <div class="mrow-ico">
                      <MachineIcon def={d} size={64} />
                    </div>
                    <div class="mrow-main">
                      <div class="mrow-title">
                        <span class="brand">{brand}</span> <b>{model}</b>
                        <span class={`pill ${m.busyJobId ? 'busy' : roof.has(m.id) ? 'roof' : 'out'}`}>
                          {m.busyJobId ? 'w pracy' : roof.has(m.id) ? 'pod dachem' : 'pod chmurką'}
                        </span>
                      </div>
                      <Condition value={m.condition} />
                      <div class="mrow-sub">
                        <span>{Math.round(m.hours).toLocaleString('pl-PL')} mth</span>
                        <span
                          class={risk10 > 0.15 ? 'warn' : 'muted'}
                          title="Szansa awarii w ciągu 10 godzin pracy (rośnie z wiekiem, przebiegiem i zużyciem)"
                        >
                          awaria {Math.round(risk10 * 100)}% / 10 h
                        </span>
                        <span class="muted">wartość {fmtMoney(machineValue(pctx(), m.id))}</span>
                      </div>
                    </div>
                    <div class="mrow-buy">
                      {!m.busyJobId && cost > 0 && (
                        <button
                          class="small primary"
                          onClick={() => run({ type: 'RepairMachine', machineId: m.id })}
                        >
                          Napraw · {fmtMoney(cost)}
                        </button>
                      )}
                      {!m.busyJobId && (
                        <button
                          class="small"
                          title="Handlarz płaci wartość rynkową minus marża"
                          onClick={() => {
                            if (confirm(`Sprzedać ${c.machineName(d.id)} za ${fmtMoney(offer)}?`))
                              run({ type: 'SellMachine', machineId: m.id });
                          }}
                        >
                          Sprzedaj · {fmtMoney(offer)}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </>
  );
}

/** Giełda maszyn używanych – ten sam układ wierszy co katalog. */
export function UsedMarket() {
  const s = sim().state,
    c = sim().content;
  const list = [...(s.usedMachines ?? [])].sort((a, b) => a.untilTick - b.untilTick);
  const maxHp = maxTractorHp();
  if (!list.length)
    return <p class="empty">Na giełdzie nie ma teraz ofert – nowe ogłoszenia pojawiają się co kilka dni.</p>;
  return (
    <>
      <p class="tiny muted">
        Maszyny od handlarzy i sąsiadów: taniej niż nowe, ale zużyte – częściej się psują. Dostawa{' '}
        {c.balance.usedMarket.deliveryHours} h.
      </p>
      <div class="mlist">
        {list.map((l) => {
          const d = c.machine(l.defId);
          const { brand, model } = c.brandModel(d.id);
          const fresh = {
            id: '',
            defId: l.defId,
            condition: l.condition,
            hours: l.hours,
            busyJobId: null,
            boughtTick: 0,
          };
          const risk10 = 1 - Math.exp(-breakdownRate(pctx(), fresh) * 10);
          const save = 1 - l.price / d.price;
          const short = s.cash < l.price;
          return (
            <div key={l.id} class="mrow">
              <div class="mrow-ico">
                <MachineIcon def={d} size={64} />
              </div>
              <div class="mrow-main">
                <div class="mrow-title">
                  <span class="brand">{brand}</span> <b>{model}</b>
                  <span class="pill save">−{Math.round(save * 100)}%</span>
                </div>
                <Condition value={l.condition} />
                <div class="mrow-sub">
                  <span>{l.hours.toLocaleString('pl-PL')} mth</span>
                  <span class={risk10 > 0.15 ? 'warn' : 'muted'}>
                    awaria {Math.round(risk10 * 100)}% / 10 h
                  </span>
                  <HpFit d={d} maxHp={maxHp} />
                  <span class="muted">do {formatDate(l.untilTick)}</span>
                </div>
              </div>
              <div class="mrow-buy">
                <b class="price">{fmtMoney(l.price)}</b>
                <span class="tiny muted strike">{fmtMoney(d.price)}</span>
                <button
                  class={`small ${short ? '' : 'primary'}`}
                  disabled={short}
                  onClick={() => run({ type: 'BuyUsedMachine', listingId: l.id })}
                >
                  Kup
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
