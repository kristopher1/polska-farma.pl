import { env, ui, useGameVersion } from '../app/store';
import { run } from '../app/session';
import { fieldOpBlocker } from '../core/commands';
import type { Operation } from '../core/content/schema';
import { STAGE_NAMES } from '../core/systems/crops';
import { OP_NAMES } from '../core/systems/jobs';
import { landValue } from '../core/systems/land';
import { formatDate } from '../core/time';
import { fmtHa, fmtMoney } from './format';

const USE_NAMES = {
  arable: 'grunt orny',
  meadow: 'łąka / pastwisko',
  forest: 'las',
  built: 'zabudowa',
  water: 'woda',
  road: 'droga',
  other: 'inne',
};
const SURFACE_NAMES = {
  stubble: 'ściernisko',
  ploughed: 'zaorane',
  cultivated: 'uprawione (gotowe do siewu)',
  sown: 'zasiane',
  grass: 'ruń łąkowa',
};
const OPS: Operation[] = ['plough', 'cultivate', 'sow', 'fertilize', 'spray', 'harvest'];
const OP_ICON: Record<Operation, string> = {
  plough: '⛏',
  cultivate: '〰',
  sow: '🌱',
  fertilize: '🧪',
  spray: '💧',
  harvest: '🌾',
  transport: '🚚',
};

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
            </td>
          </tr>
          <tr>
            <td>Wymiary</td>
            <td>
              {wp.lengthM.toFixed(0)} × {wp.widthM.toFixed(1)} m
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
                <b class="accent">Ty</b>
              ) : st.forSale ? (
                <span class="tag sale">sąsiad – na sprzedaż</span>
              ) : (
                'sąsiad'
              )}
            </td>
          </tr>
          <tr>
            <td>Dojazd</td>
            <td>{(wp.distanceToFarmM / 1000).toFixed(2)} km</td>
          </tr>
          {(wp.landUse === 'arable' || wp.landUse === 'meadow') && (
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
      {mine && wp.landUse === 'arable' && (
        <div class="ops">
          {OPS.map((op) => {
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
      {mine && !sim.world.world.startParcels.slice(0, 1).includes(id) && (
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
