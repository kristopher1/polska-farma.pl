import { useState } from 'preact/hooks';
import { env, ui, useGameVersion } from '../app/store';
import { run } from '../app/session';
import { groupActive } from '../core/systems/consolidation';
import { farmerHa, farmerStyleName, tenderDeposit, villageState } from '../core/systems/village';
import type { Tender } from '../core/state';
import { formatDate } from '../core/time';
import { fmtHa, fmtMoney } from './format';

const sim = () => env.game!.sim;
const pctx = () => ({ state: sim().state, content: sim().content, world: sim().world, events: [] });

function show(id: string) {
  ui.selected.value = id;
  env.game!.renderer?.select(id);
  env.game!.renderer?.focus(sim().world.parcel(id).centroid, 2);
}

function TenderRow({ t }: { t: Tender }) {
  const ctx = pctx();
  const wp = sim().world.parcel(t.parcelId);
  const [bid, setBid] = useState(t.playerBid ?? Math.round((t.startPrice * 1.1) / 100) * 100);
  return (
    <div class="bcard" style={{ alignItems: 'flex-start' }}>
      <span class="bico">📜</span>
      <div style={{ flex: 1 }}>
        <b>
          Działka {wp.nr} · {fmtHa(wp.areaHa)} · kl. {wp.soil}
        </b>{' '}
        <button class="small" onClick={() => show(t.parcelId)}>
          Pokaż
        </button>
        <br />
        <span class="small muted">
          cena wywoławcza {fmtMoney(t.startPrice)} · wadium {fmtMoney(tenderDeposit(ctx, t))} · oferty do{' '}
          {formatDate(t.deadlineTick)} · dojazd {(wp.distanceToFarmM / 1000).toFixed(1)} km
        </span>
        <div class="actions">
          <input
            type="number"
            step="100"
            min={t.startPrice}
            value={bid}
            style={{ width: '110px' }}
            onInput={(e) => setBid(Math.round(+(e.target as HTMLInputElement).value))}
          />
          <button
            class="small primary"
            disabled={bid < t.startPrice}
            onClick={() => run({ type: 'BidTender', tenderId: t.id, amount: bid })}
          >
            {t.playerBid === null ? 'Złóż ofertę' : 'Zmień ofertę'}
          </button>
          {t.playerBid !== null && (
            <>
              <span class="small green">Twoja oferta: {fmtMoney(t.playerBid)}</span>
              <button class="small" onClick={() => run({ type: 'WithdrawBid', tenderId: t.id })}>
                Wycofaj
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function VillagePanel() {
  useGameVersion();
  const ctx = pctx();
  const v = villageState(ctx);
  const s = sim().state;
  const groups = Object.values(v.groups);
  return (
    <>
      <h3>Przetargi KOWR</h3>
      <p class="small muted">
        Oferty w kopertach: wygrywa najwyższa. Wadium wpłacasz przy pierwszej ofercie – wraca, gdy przegrasz;
        przepada, gdy wygrasz i nie dopłacisz reszty. Sąsiedzi z przyległą ziemią licytują wyżej.
      </p>
      {v.tenders.length === 0 && (
        <p class="small muted">Brak ogłoszonych przetargów. Następny ok. {formatDate(v.nextTenderTick)}.</p>
      )}
      {v.tenders.map((t) => (
        <TenderRow key={t.id} t={t} />
      ))}

      <h3>Pola scalone</h3>
      <p class="small muted">
        Zaznacz sąsiadujące działki (Shift + klik) i wybierz „Scal działki”. Pole scalone pracuje się jednym
        przejazdem – mniej dojazdów i nawrotów.
      </p>
      {groups.length === 0 && <p class="small muted">Nie masz pól scalonych.</p>}
      {groups.map((g) => {
        const area = g.parcels.reduce((a, id) => a + sim().world.parcel(id).areaHa, 0);
        const active = groupActive(ctx, g);
        return (
          <div key={g.id} class="bcard">
            <span class="bico">🧩</span>
            <div>
              <b>
                {g.parcels.map((id) => sim().world.parcel(id).nr).join(' + ')} · {fmtHa(area)}
              </b>
              <br />
              <span class="small muted">
                {s.clock.tick < g.readyTick
                  ? `geodeta pracuje – gotowe ok. ${formatDate(g.readyTick)}`
                  : active
                    ? 'jedno pole robocze'
                    : 'czeka: stan działek różny – wyrównaj zabiegi'}
              </span>
            </div>
            <button class="small" onClick={() => show(g.parcels[0]!)}>
              Pokaż
            </button>
            <button class="small" onClick={() => run({ type: 'SplitField', groupId: g.id })}>
              Podziel
            </button>
          </div>
        );
      })}

      <h3>Sąsiedzi</h3>
      <table class="table">
        <tbody>
          {v.farmers.map((f) => (
            <tr key={f.id}>
              <td>
                <b>{f.name}</b>
              </td>
              <td class="small muted">{farmerStyleName(f)}</td>
              <td>{fmtHa(farmerHa(ctx, f.id))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
