import { env, ui, useGameVersion } from '../app/store';
import { run } from '../app/session';
import { fieldOpBlocker } from '../core/commands';
import type { Operation } from '../core/content/schema';
import { STAGE_NAMES } from '../core/systems/crops';
import { OP_NAMES } from '../core/systems/jobs';
import { landValue } from '../core/systems/land';
import { formatDate } from '../core/time';
import { knownPh, phLabel, soilTestValid } from '../core/systems/agronomy';
import { farmerOf, tenderFor } from '../core/systems/village';
import { groupActive, groupOf } from '../core/systems/consolidation';
import { fmtHa, fmtMoney } from './format';
import { fmtAmount } from '../core/ctx';
import { fmtTph, pct } from '../core/systems/meadow';
import type { MeadowState } from '../core/state';

const USE_NAMES = {
  arable: 'grunt orny',
  meadow: 'łąka / pastwisko',
  forest: 'las',
  built: 'zabudowa',
  water: 'woda',
  road: 'droga',
  other: 'inne',
};
export const SURFACE_NAMES = {
  stubble: 'ściernisko',
  ploughed: 'zaorane',
  cultivated: 'uprawione (gotowe do siewu)',
  sown: 'zasiane',
  grass: 'ruń łąkowa',
};
export const OPS: Operation[] = [
  'manure',
  'lime',
  'plough',
  'cultivate',
  'sow',
  'fertilize',
  'spray',
  'harvest',
];
export const MEADOW_OPS: Operation[] = ['mow', 'ted', 'rake', 'bale', 'wrap', 'collect'];
export const SWATH_NAMES = {
  mown: 'skoszona, leży w pokosie',
  tedded: 'przetrząśnięta, schnie',
  raked: 'zgrabiona w wały',
};
const km = (m: number) => (m / 1000).toLocaleString('pl-PL', { maximumFractionDigits: 2 });
export const OP_ICON: Record<Operation, string> = {
  plough: '⛏',
  cultivate: '〰',
  sow: '🌱',
  fertilize: '🧪',
  spray: '💧',
  harvest: '🌾',
  transport: '🚚',
  mow: '✂',
  ted: '🌀',
  rake: '〽',
  bale: '▣',
  wrap: '◎',
  collect: '🚜',
  manure: '🟫',
  lime: '⚪',
};

function SoilRows({ id }: { id: string }) {
  const sim = env.game!.sim;
  const ctx = { state: sim.state, content: sim.content, world: sim.world, events: [] };
  const st = sim.state.parcels[id]!;
  const ph = knownPh(ctx, id);
  const valid = soilTestValid(ctx, id);
  const hist = st.history ?? [];
  return (
    <>
      <tr>
        <td>Odczyn</td>
        <td>
          {ph !== null ? (
            <>
              <b class={ph < 5.6 ? 'red' : ph < 6.0 ? 'warn' : ''}>pH {ph.toFixed(1)}</b>{' '}
              <span class="small muted">
                {phLabel(ph)} · badanie {formatDate(st.soilTest!.tick)}
                {!valid && ' (nieaktualne)'}
              </span>
            </>
          ) : (
            <span class="muted">nieznany – zleć badanie gleby</span>
          )}
          {!valid && (
            <button
              class="small"
              style={{ marginLeft: '6px' }}
              onClick={() => run({ type: 'SoilTest', parcelIds: [id] })}
            >
              Badanie ({fmtMoney(sim.content.balance.agronomy.soilTestCost)})
            </button>
          )}
        </td>
      </tr>
      {sim.world.parcel(id).landUse === 'arable' && (
        <tr>
          <td>Przedplon</td>
          <td>
            {hist.length ? (
              hist.map((h) => `${sim.content.crop(h.cropId).name} (${h.year})`).join(' ← ')
            ) : (
              <span class="muted">nieznany</span>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

export function ParcelCard() {
  useGameVersion();
  const id = ui.selected.value;
  const g = env.game;
  if (!id || !g) return null;
  const sim = g.sim;
  const wp = sim.world.parcel(id);
  const st = sim.state.parcels[id]!;
  const ctx = { state: sim.state, content: sim.content, world: sim.world, events: [] };
  const crop = st.crop ? sim.content.crop(st.crop.cropId) : null;
  const job = st.busyJobId ? sim.state.jobs.find((j) => j.id === st.busyJobId) : null;
  const mine = st.owner === 'player';
  const md = st.meadow;
  const nextGdd = crop && st.crop!.stage < 5 ? crop.stagesGdd[st.crop!.stage]! : 0;
  const prevGdd = crop && st.crop!.stage > 0 ? crop.stagesGdd[st.crop!.stage - 1]! : 0;
  const stageProgress = crop
    ? st.crop!.stage >= 5
      ? 1
      : (st.crop!.gdd - prevGdd) / Math.max(1, nextGdd - prevGdd)
    : 0;
  return (
    <aside class="card parcel-card">
      <div class="row">
        <h3>Działka {wp.nr}</h3>
        <button
          class="icon"
          title="Zamknij (Esc)"
          onClick={() => {
            ui.selected.value = null;
            g.renderer?.select(null);
          }}
        >
          ✕
        </button>
      </div>
      <p class="muted small">
        {wp.id}
        {wp.synthetic && <b class="warn"> · TYMCZASOWA</b>}
      </p>
      <table class="kv">
        <tbody>
          <tr>
            <td>Powierzchnia</td>
            <td>
              <b>{fmtHa(wp.areaHa)}</b>
              {wp.registryAreaHa && (
                <span class="small muted">
                  {' '}
                  pola · ewid. {fmtHa(wp.registryAreaHa)}, w tym siedlisko {fmtHa(wp.farmyardHa ?? 0)}
                </span>
              )}
            </td>
          </tr>
          <tr>
            <td>Wymiary</td>
            <td>
              {wp.lengthM.toFixed(0)} × {wp.widthM.toFixed(1)} m
            </td>
          </tr>
          <tr>
            <td>Obręb</td>
            <td>
              {sim.world.world.obreby?.find((o) => o.id === (wp.obreb ?? sim.world.world.obrebId))?.name ??
                sim.world.world.name}
            </td>
          </tr>
          <tr>
            <td>Użytek</td>
            <td>{USE_NAMES[wp.landUse]}</td>
          </tr>
          <tr>
            <td>Gleba</td>
            <td>
              klasa {wp.soil} <span class="muted">(szacunkowa)</span>
            </td>
          </tr>
          <tr>
            <td>Właściciel</td>
            <td>
              {mine ? (
                st.lease ? (
                  <b class="accent">Ty – dzierżawa</b>
                ) : (
                  <b class="accent">Ty</b>
                )
              ) : st.forSale ? (
                <span class="tag sale">{farmerOf(ctx, id)?.name ?? 'sąsiad'} – na sprzedaż</span>
              ) : st.leaseOffer > 0 ? (
                <span class="tag lease">{farmerOf(ctx, id)?.name ?? 'sąsiad'} – do dzierżawy</span>
              ) : (
                (farmerOf(ctx, id)?.name ?? 'sąsiad')
              )}
              {tenderFor(ctx, id) && (
                <div class="small">
                  <span class="tag sale">przetarg KOWR</span> do{' '}
                  {formatDate(tenderFor(ctx, id)!.deadlineTick)}, cena wywoławcza{' '}
                  {fmtMoney(tenderFor(ctx, id)!.startPrice)}{' '}
                  <button class="small" onClick={() => (ui.panel.value = 'village')}>
                    Oferta
                  </button>
                </div>
              )}
              {st.groupId && groupOf(ctx, id) && (
                <div class="small muted">
                  pole scalone:{' '}
                  {groupOf(ctx, id)!
                    .parcels.map((p) => sim.world.parcel(p).nr)
                    .join(' + ')}
                  {groupActive(ctx, groupOf(ctx, id)) ? '' : ' (jeszcze nie działa)'}
                </div>
              )}
            </td>
          </tr>
          <tr>
            <td>Dojazd</td>
            <td>
              {km(wp.distanceToFarmM)} km
              {wp.route && wp.route.pavedM + wp.route.dirtM > 0 && (
                <div class="small muted">
                  {[
                    wp.route.pavedM > 0 && `asfalt ${km(wp.route.pavedM)}`,
                    wp.route.dirtM > 0 && `gruntówka ${km(wp.route.dirtM)}`,
                    wp.route.offroadM > 0 && `miedza ${km(wp.route.offroadM)}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
            </td>
          </tr>
          {mine && (wp.landUse === 'arable' || wp.landUse === 'meadow') && <SoilRows id={id} />}
          {wp.landUse === 'meadow' && md && <MeadowRows md={md} />}
          {wp.landUse === 'arable' && (
            <tr>
              <td>Stan</td>
              <td>
                {crop ? (
                  <>
                    <b>{crop.name}</b> · {STAGE_NAMES[st.crop!.stage]}
                  </>
                ) : (
                  SURFACE_NAMES[st.surface]
                )}
                {st.manured && <span class="small green"> · obornik rozrzucony</span>}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {crop && mine && (
        <>
          <div class="bar" title="Postęp do następnej fazy (stopniodni)">
            <span style={{ width: `${Math.round(stageProgress * 100)}%` }} />
          </div>
          <p class="small muted">
            Zasiano {formatDate(st.crop!.sownTick)} · {st.crop!.fertilized ? '✓ nawożone' : '✗ bez nawozu'} ·{' '}
            {st.crop!.sprayed ? '✓ oprysk' : '✗ bez oprysku'}
          </p>
        </>
      )}
      {job && job.data.kind === 'field' && (
        <p class="notice small">⏳ Trwa: {OP_NAMES[job.data.op].toLowerCase()}</p>
      )}
      {mine && (wp.landUse === 'arable' || wp.landUse === 'meadow') && (
        <div class="ops">
          {(wp.landUse === 'meadow' ? MEADOW_OPS : OPS).map((op) => {
            const block = fieldOpBlocker(ctx, id, op);
            return (
              <button
                key={op}
                disabled={!!block}
                title={block ?? OP_NAMES[op]}
                class={!block ? 'primary' : ''}
                onClick={() => (ui.dispatch.value = { parcelId: id, op })}
              >
                {OP_ICON[op]} {OP_NAMES[op].split(' (')[0]}
              </button>
            );
          })}
        </div>
      )}
      {mine && st.lease && (
        <div class="buy">
          <p class="small">
            Dzierżawa do <b>{formatDate(st.lease.untilTick)}</b> · czynsz {fmtMoney(st.lease.rentPerYear)}/rok
            <br />
            <span class="muted">następna płatność {formatDate(st.lease.nextPaymentTick)}</span>
          </p>
          <button
            class="danger small"
            onClick={() => {
              if (
                confirm(
                  `Wypowiedzieć dzierżawę działki ${wp.nr}? Zapłacony czynsz przepada, uprawa wraca do właściciela.`,
                )
              )
                run({ type: 'EndLease', parcelId: id });
            }}
          >
            Wypowiedz dzierżawę
          </button>
        </div>
      )}
      {!mine && st.leaseOffer > 0 && (
        <div class="buy">
          <p>
            Dzierżawa: <b>{fmtMoney(st.leaseOffer)}/rok</b>{' '}
            <span class="muted">({fmtMoney(st.leaseOffer / wp.areaHa)}/ha)</span>
            <br />
            <span class="small muted">
              na {sim.content.balance.land.leaseYears} lata, do 1 października · czynsz z góry za rok
            </span>
          </p>
          <button class="primary" onClick={() => run({ type: 'LeaseParcel', parcelId: id })}>
            Weź w dzierżawę
          </button>
        </div>
      )}
      {!mine && st.forSale && (
        <div class="buy">
          <p>
            Cena: <b>{fmtMoney(st.askPrice)}</b>{' '}
            <span class="muted">({fmtMoney(st.askPrice / wp.areaHa)}/ha)</span>
          </p>
          <button class="primary" onClick={() => run({ type: 'BuyParcel', parcelId: id })}>
            Kup działkę
          </button>
        </div>
      )}
      {mine && !st.lease && !sim.world.world.startParcels.slice(0, 1).includes(id) && (
        <button
          class="danger small"
          onClick={() => {
            if (
              confirm(
                `Sprzedać działkę ${wp.nr} sąsiadowi za ok. ${fmtMoney(landValue(ctx, id) * sim.content.balance.land.sellToNpcFactor)}?`,
              )
            )
              run({ type: 'SellParcel', parcelId: id });
          }}
        >
          Sprzedaj działkę
        </button>
      )}
    </aside>
  );
}

function MeadowRows({ md }: { md: MeadowState }) {
  const s = md.swath;
  const b = md.bales;
  return (
    <>
      <tr>
        <td>Trawa</td>
        <td>
          <b>{fmtTph(md.grassTph)}</b> siana <span class="muted">· pokosów w roku: {md.cutsThisYear}</span>
        </td>
      </tr>
      {s && (
        <tr>
          <td>Pokos</td>
          <td>
            {SWATH_NAMES[s.stage]}
            <div class="small">
              wilgotność{' '}
              <b class={s.moisture <= 0.22 ? 'good' : s.moisture <= 0.65 ? 'warn' : 'bad'}>
                {pct(s.moisture)}
              </b>{' '}
              · jakość {pct(s.quality)} · {fmtAmount(s.tons, 't')}
            </div>
            <div class="small muted">
              {s.moisture <= 0.22
                ? 'Suche – można prasować na siano.'
                : s.moisture <= 0.65
                  ? 'Podsuszone – bele okrągłe na sianokiszonkę albo czekaj na siano.'
                  : 'Za mokre do prasowania.'}
            </div>
          </td>
        </tr>
      )}
      {b && (
        <tr>
          <td>Bele</td>
          <td>
            {b.count} {b.kind === 'square' ? 'kostek' : 'bel'}{' '}
            {b.commodity === 'hay' ? 'siana' : 'sianokiszonki'}
            {b.kind === 'round' && (b.wrapped ? ' · owinięte' : ' · nieowinięte')}
            <div class="small">
              {fmtAmount(b.tons, 't')} · jakość{' '}
              <b class={b.quality > 0.8 ? 'good' : b.quality > 0.6 ? 'warn' : 'bad'}>{pct(b.quality)}</b>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
