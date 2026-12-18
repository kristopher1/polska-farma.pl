import { useState } from 'preact/hooks';
import { env, ui, useGameVersion } from '../app/store';
import { run } from '../app/session';
import type { AnimalDef } from '../core/content/schema';
import {
  animalPlaces,
  animalsState,
  dailyNeed,
  feedOrder,
  feedStock,
  group,
  saleValue,
  vetCost,
} from '../core/systems/animals';
import { sellPrice } from '../core/systems/market';
import { fmtAmount, fmtMoney } from './format';

const sim = () => env.game!.sim;
const pctx = () => ({ state: sim().state, content: sim().content, world: sim().world, events: [] });

function Herd({ a }: { a: AnimalDef }) {
  const ctx = pctx();
  const g = group(ctx, a.id);
  const places = animalPlaces(ctx, a.place);
  const [n, setN] = useState(a.buyStep);
  const as = animalsState(ctx);
  const c = sim().content;
  const prod = a.product;
  const pending = prod ? (as.pending[prod.commodity] ?? 0) : 0;
  const eff = g.fed * (0.5 + (0.5 * g.health) / 100);
  return (
    <div class="herd">
      <div class="row">
        <b>
          {a.icon} {a.name}
        </b>
        <span class="small">
          {g.count} / {places} miejsc
        </span>
      </div>
      {places === 0 && g.count === 0 ? (
        <p class="small muted">Brak budynku – postaw go w panelu Budowa.</p>
      ) : (
        <>
          {g.count > 0 && (
            <>
              <div class="bar" title={`Zdrowie ${Math.round(g.health)}%`}>
                <span
                  style={{
                    width: `${g.health}%`,
                    background: g.health < 50 ? 'var(--red)' : undefined,
                  }}
                />
              </div>
              <span class={`small ${g.fed < 0.95 ? 'warn' : 'muted'}`}>
                zdrowie {Math.round(g.health)}% · najedzenie {Math.round(g.fed * 100)}%
                {prod &&
                  ` · ${fmtAmount(g.count * prod.perDay * eff, c.commodity(prod.commodity).unit)}/dobę, czeka na odbiór ${fmtAmount(pending, c.commodity(prod.commodity).unit)} (co ${prod.collectEveryDays} d, ${sellPrice(ctx, prod.commodity).toFixed(2)} zł/${c.commodity(prod.commodity).unit})`}
              </span>
            </>
          )}
          {a.fattening &&
            (g.batches ?? []).map((bt) => {
              const ready = bt.weightKg >= a.fattening!.readyKg;
              const daysLeft = Math.ceil((a.fattening!.readyKg - bt.weightKg) / a.fattening!.gainKgPerDay);
              return (
                <div key={bt.id} class="row batch">
                  <span class="small">
                    {bt.count} szt. · {Math.round(bt.weightKg)} kg{' '}
                    {ready ? (
                      <b class="green">gotowe</b>
                    ) : (
                      <span class="muted">
                        (do {a.fattening!.readyKg} kg ok. {daysLeft} d)
                      </span>
                    )}
                  </span>
                  <button
                    class={`small ${ready ? 'primary' : ''}`}
                    onClick={() => {
                      const v = saleValue(ctx, a.id, bt.count, bt.id);
                      if (
                        ready ||
                        confirm(`Tuczniki nie mają jeszcze masy ubojowej. Sprzedać za ${fmtMoney(v)}?`)
                      )
                        run({ type: 'SellAnimals', animalId: a.id, count: bt.count, batchId: bt.id });
                    }}
                  >
                    Sprzedaj · {fmtMoney(saleValue(ctx, a.id, bt.count, bt.id))}
                  </button>
                </div>
              );
            })}
          <div class="actions">
            <input
              type="number"
              min="1"
              step={a.buyStep}
              value={n}
              style={{ width: '64px' }}
              onInput={(e) => setN(Math.max(1, Math.round(+(e.target as HTMLInputElement).value)))}
            />
            <button
              class="small primary"
              onClick={() => run({ type: 'BuyAnimals', animalId: a.id, count: n })}
            >
              Kup · {fmtMoney(n * a.price)}
            </button>
            {!a.fattening && g.count > 0 && (
              <button
                class="small"
                onClick={() => {
                  const k = Math.min(n, g.count);
                  if (confirm(`Sprzedać ${k} szt. za ${fmtMoney(saleValue(ctx, a.id, k))}?`))
                    run({ type: 'SellAnimals', animalId: a.id, count: k });
                }}
              >
                Sprzedaj {Math.min(n, g.count)}
              </button>
            )}
            {g.count > 0 && g.health < c.balance.animals.vetHealth && (
              <button class="small" onClick={() => run({ type: 'CallVet', animalId: a.id })}>
                🩺 Weterynarz · {fmtMoney(vetCost(ctx, a.id))}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Feed() {
  const ctx = pctx();
  const c = sim().content;
  const need = dailyNeed(ctx);
  const as = animalsState(ctx);
  const blocked = new Set(as.feedBlocked);
  const feeds = c.commodities.filter((x) => x.feed);
  const days = (grp: 'grain' | 'roughage') =>
    need[grp] > 0 ? Math.floor(feedStock(ctx, grp) / need[grp]) : null;
  const order = { grain: feedOrder(ctx, 'grain'), roughage: feedOrder(ctx, 'roughage') };
  return (
    <>
      <h3>Pasze</h3>
      <table class="table">
        <tbody>
          {(['grain', 'roughage'] as const).map((grp) => {
            const d = days(grp);
            return (
              <tr key={grp}>
                <td>{grp === 'grain' ? 'Treściwa (zboża, mieszanka)' : 'Objętościowa (siano)'}</td>
                <td>{fmtAmount(need[grp], 'kg')}/dobę</td>
                <td class={d !== null && d < 5 ? 'red' : ''}>{d === null ? '–' : `starczy na ${d} d`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p class="small muted">
        Zwierzęta jedzą najpierw najtańszą paszę z magazynu. Odznacz płody, których nie chcesz skarmiać (np.
        pszenicę na sprzedaż). Mieszankę paszową kupisz w sklepie.
      </p>
      <div class="feedlist">
        {feeds.map((f) => {
          const have = sim().state.inventory[f.id] ?? 0;
          const used = as.lastFeed[f.id] ?? 0;
          const grp = f.feed!.group;
          const rank = order[grp].indexOf(f.id);
          return (
            <label key={f.id} class="check small">
              <input
                type="checkbox"
                checked={!blocked.has(f.id)}
                onChange={(e) =>
                  run({
                    type: 'SetFeedBlocked',
                    commodity: f.id,
                    blocked: !(e.target as HTMLInputElement).checked,
                  })
                }
              />{' '}
              {f.name} <span class="muted">({fmtAmount(have, f.unit)})</span>
              {rank === 0 && have > 0 && <span class="green"> · teraz</span>}
              {used > 0 && <span class="muted"> · wczoraj {fmtAmount(used, f.unit)}</span>}
            </label>
          );
        })}
      </div>
    </>
  );
}

export function AnimalsPanel() {
  useGameVersion();
  const c = sim().content;
  return (
    <>
      {c.animals.map((a) => (
        <Herd key={a.id} a={a} />
      ))}
      <Feed />
      <p class="small muted">
        Obornik zbiera się na płycie (panel Magazyn). Rozrzucony przed siewem rozrzutnikiem zastępuje
        nawożenie mineralne.{' '}
        <a
          href="#"
          onClick={(e) => {
            e.preventDefault();
            ui.panel.value = 'build';
          }}
        >
          Budynki dla zwierząt →
        </a>
      </p>
    </>
  );
}
