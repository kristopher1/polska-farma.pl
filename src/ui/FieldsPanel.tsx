import { useState } from 'preact/hooks';
import { env, toast, ui, useGameVersion } from '../app/store';
import { run } from '../app/session';
import { fieldOpBlocker } from '../core/commands';
import type { Operation } from '../core/content/schema';
import { STAGE_NAMES } from '../core/systems/crops';
import { OP_NAMES } from '../core/systems/jobs';
import { knownPh } from '../core/systems/agronomy';
import { groupActive, groupOf } from '../core/systems/consolidation';
import { fmtTph } from '../core/systems/meadow';
import { fmtHa, fmtTicks } from './format';
import { MEADOW_OPS, OP_ICON, OPS, SURFACE_NAMES, SWATH_NAMES } from './ParcelCard';
import { cropsInWindow, quickDispatchCmd } from './dispatchDefaults';
import { playerParcelEntries } from '../core/parcelIndex';

const sim = () => env.game!.sim;
const pctx = () => ({ state: sim().state, content: sim().content, world: sim().world, events: [] });

type Filter = 'all' | 'todo' | 'arable' | 'meadow' | 'busy';
type Sort = 'nr' | 'area' | 'state' | 'distance';

const FILTERS: [Filter, string][] = [
  ['all', 'Wszystkie'],
  ['todo', 'Do zrobienia'],
  ['arable', 'Orne'],
  ['meadow', 'Łąki'],
  ['busy', 'W pracy'],
];

/** Kolejność podpowiedzi „co teraz”: pierwszy niezablokowany zabieg jest zalecany. */
const NEXT_ARABLE: Operation[] = ['harvest', 'fertilize', 'spray', 'sow', 'cultivate', 'plough'];
const NEXT_MEADOW: Operation[] = ['collect', 'wrap', 'bale', 'rake', 'ted', 'mow'];

/** Zabiegi możliwe teraz na działce oraz zalecany następny krok. */
function opsFor(id: string): { ops: Operation[]; next: Operation | null } {
  const ctx = pctx();
  const meadow = sim().world.parcel(id).landUse === 'meadow';
  const ops = (meadow ? MEADOW_OPS : OPS).filter((op) => !fieldOpBlocker(ctx, id, op));
  let next = (meadow ? NEXT_MEADOW : NEXT_ARABLE).find((op) => ops.includes(op)) ?? null;
  // siew zalecany tylko w terminie którejś uprawy
  if (next === 'sow' && !cropsInWindow(sim()).length) next = null;
  return { ops, next };
}

function show(id: string) {
  ui.selected.value = id;
  ui.multi.value = [];
  env.game!.renderer?.setMulti([]);
  env.game!.renderer?.select(id);
  env.game!.renderer?.focus(sim().world.parcel(id).centroid, 2);
}

/** Opis stanu działki w jednej linii (+ druga linia ze szczegółami). */
function StateCell({ id }: { id: string }) {
  const s = sim();
  const st = s.state.parcels[id]!;
  const wp = s.world.parcel(id);
  if (wp.landUse === 'meadow') {
    const md = st.meadow;
    if (!md) return <span class="muted">łąka</span>;
    return (
      <>
        <b>Łąka</b> · trawa {fmtTph(md.grassTph)}
        <div class="small muted">
          {md.bales
            ? `${md.bales.count} ${md.bales.kind === 'square' ? 'kostek' : 'bel'} na polu${md.bales.kind === 'round' && !md.bales.wrapped ? ', nieowinięte' : ''}`
            : md.swath
              ? `${SWATH_NAMES[md.swath.stage]} · wilg. ${Math.round(md.swath.moisture * 100)}%`
              : `pokosów w roku: ${md.cutsThisYear}`}
        </div>
      </>
    );
  }
  if (wp.landUse !== 'arable') return <span class="muted">—</span>;
  const c = st.crop;
  if (!c)
    return (
      <>
        {SURFACE_NAMES[st.surface]}
        {st.manured && <div class="small green">obornik rozrzucony</div>}
      </>
    );
  const def = s.content.crop(c.cropId);
  const prev = c.stage > 0 ? def.stagesGdd[c.stage - 1]! : 0;
  const nextG = c.stage < 5 ? def.stagesGdd[c.stage]! : 1;
  const k = c.stage >= 5 ? 1 : (c.gdd - prev) / Math.max(1, nextG - prev);
  return (
    <>
      <b>{def.name}</b> · <span class={c.stage >= 5 ? 'green' : ''}>{STAGE_NAMES[c.stage]}</span>
      <div class="bar thin" title="Postęp do następnej fazy">
        <span style={{ width: `${Math.round(k * 100)}%` }} />
      </div>
      <div class="small muted">
        <span class={c.fertilized ? 'green' : 'warn'}>{c.fertilized ? '✓' : '✗'} nawóz</span> ·{' '}
        <span class={c.sprayed || def.sprayLPerHa === 0 ? 'green' : 'warn'}>
          {c.sprayed || def.sprayLPerHa === 0 ? '✓' : '✗'} oprysk
        </span>
      </div>
    </>
  );
}

function JobCell({ id }: { id: string }) {
  const s = sim().state;
  const jid = s.parcels[id]!.busyJobId;
  const job = jid ? s.jobs.find((j) => j.id === jid) : null;
  if (!job || job.data.kind !== 'field') return null;
  const queued = job.start > s.clock.tick;
  return (
    <div class="small">
      ⏳ {OP_NAMES[job.data.op].split(' (')[0]}{' '}
      <span class="muted">
        {queued
          ? `w kolejce, start za ${fmtTicks(job.start - s.clock.tick)}`
          : `zostało ${fmtTicks(job.end - s.clock.tick)}`}
      </span>
    </div>
  );
}

export function FieldsPanel() {
  useGameVersion();
  const s = sim();
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('nr');
  const [quick, setQuick] = useState(false);
  const [sel, setSel] = useState<string[]>([]);
  const inWin = cropsInWindow(s);
  const [cropId, setCrop] = useState<string>('');
  const sowCrop = inWin.some((c) => c.id === cropId) ? cropId : (inWin[0]?.id ?? '');

  const mine = playerParcelEntries(s.state).map(([id]) => id);
  const info = new Map(mine.map((id) => [id, opsFor(id)]));
  const ctx = pctx();

  const rows = mine
    .filter((id) => {
      const wp = s.world.parcel(id);
      const st = s.state.parcels[id]!;
      if (filter === 'arable') return wp.landUse === 'arable';
      if (filter === 'meadow') return wp.landUse === 'meadow';
      if (filter === 'busy') return !!st.busyJobId;
      if (filter === 'todo') return !!info.get(id)!.next;
      return true;
    })
    .sort((a, b) => {
      const wa = s.world.parcel(a),
        wb = s.world.parcel(b);
      if (sort === 'area') return wb.areaHa - wa.areaHa;
      if (sort === 'distance') return wa.distanceToFarmM - wb.distanceToFarmM;
      if (sort === 'state') {
        const ka = s.state.parcels[a]!.crop?.cropId ?? s.state.parcels[a]!.surface;
        const kb = s.state.parcels[b]!.crop?.cropId ?? s.state.parcels[b]!.surface;
        if (ka !== kb) return ka.localeCompare(kb);
      }
      return wa.nr.localeCompare(wb.nr, 'pl', { numeric: true });
    });

  // podsumowanie
  const total = mine.reduce((a, id) => a + s.world.parcel(id).areaHa, 0);
  const leased = mine.filter((id) => s.state.parcels[id]!.lease);
  const byCrop = new Map<string, number>();
  for (const id of mine) {
    const st = s.state.parcels[id]!;
    const wp = s.world.parcel(id);
    const key =
      wp.landUse === 'meadow'
        ? 'Łąki'
        : st.crop
          ? s.content.crop(st.crop.cropId).name
          : wp.landUse === 'arable'
            ? 'Bez uprawy'
            : 'Inne';
    byCrop.set(key, (byCrop.get(key) ?? 0) + wp.areaHa);
  }
  const todo = mine.filter((id) => info.get(id)!.next).length;

  const dispatch = (id: string, op: Operation) => {
    if (!quick) {
      ui.dispatch.value = { parcelId: id, op };
      return;
    }
    if (op === 'sow' && !sowCrop) {
      toast('Teraz nie ma terminu siewu żadnej uprawy.', 'bad');
      return;
    }
    if (run(quickDispatchCmd(s, id, op, op === 'sow' ? sowCrop : undefined)))
      toast(`Zaplanowano: ${OP_NAMES[op].toLowerCase()} na działce ${s.world.parcel(id).nr}.`, 'good');
  };

  // zaznaczone wiersze: zabiegi hurtem (okno wysyłki z listą działek)
  const selIds = sel.filter((id) => mine.includes(id));
  const selOps = [...OPS, ...MEADOW_OPS]
    .map((op) => ({ op, ok: selIds.filter((id) => !fieldOpBlocker(ctx, id, op)) }))
    .filter((x) => x.ok.length);
  const toggle = (id: string) =>
    setSel(selIds.includes(id) ? selIds.filter((x) => x !== id) : [...selIds, id]);
  const allShown = rows.length > 0 && rows.every((id) => selIds.includes(id));

  return (
    <>
      <p class="small">
        <b>{mine.length}</b> działek · <b>{fmtHa(total)}</b>
        {leased.length > 0 && (
          <span class="muted">
            {' '}
            · w dzierżawie {leased.length} (
            {fmtHa(leased.reduce((a, id) => a + s.world.parcel(id).areaHa, 0))})
          </span>
        )}
        {' · '}
        <span class={todo ? 'warn' : 'green'}>do zrobienia teraz: {todo}</span>
      </p>
      <p class="small muted">
        {[...byCrop.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([k, v]) => `${k} ${fmtHa(v)}`)
          .join(' · ')}
      </p>

      <div class="actions fields-filters">
        {FILTERS.map(([f, name]) => (
          <button key={f} class={`small ${filter === f ? 'primary' : ''}`} onClick={() => setFilter(f)}>
            {name}
          </button>
        ))}
        <select value={sort} onChange={(e) => setSort((e.target as HTMLSelectElement).value as Sort)}>
          <option value="nr">sortuj: numer</option>
          <option value="area">sortuj: powierzchnia</option>
          <option value="state">sortuj: uprawa / stan</option>
          <option value="distance">sortuj: odległość</option>
        </select>
      </div>

      <div class="fields-quick">
        <label class="check">
          <input
            type="checkbox"
            checked={quick}
            onChange={(e) => setQuick((e.target as HTMLInputElement).checked)}
          />{' '}
          <b>Szybka wysyłka</b>{' '}
          <span class="small muted">
            – klik w zabieg od razu dodaje zadanie do kolejki (domyślny zestaw i kierowca)
          </span>
        </label>
        {quick && (
          <label class="small">
            Siew:{' '}
            {inWin.length ? (
              <select value={sowCrop} onChange={(e) => setCrop((e.target as HTMLSelectElement).value)}>
                {inWin.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            ) : (
              <span class="muted">teraz nie ma terminu siewu</span>
            )}
          </label>
        )}
      </div>

      {selIds.length > 0 && (
        <div class="notice fields-sel">
          <div class="row">
            <b class="small">
              Zaznaczono {selIds.length} · {fmtHa(selIds.reduce((a, id) => a + s.world.parcel(id).areaHa, 0))}
            </b>
            <span class="actions">
              <button
                class="small"
                onClick={() => {
                  ui.selected.value = null;
                  env.game!.renderer?.select(null);
                  ui.multi.value = selIds;
                  env.game!.renderer?.setMulti(selIds);
                }}
              >
                Pokaż na mapie
              </button>
              <button class="small" onClick={() => setSel([])}>
                Odznacz
              </button>
            </span>
          </div>
          {selOps.length ? (
            <div class="ops">
              {selOps.map(({ op, ok }) => (
                <button
                  key={op}
                  class="small primary"
                  title={`Jeden zestaw obrobi działki po kolei (${ok.length} z ${selIds.length})`}
                  onClick={() => (ui.dispatch.value = { parcelId: ok[0]!, op, batch: ok })}
                >
                  {OP_ICON[op]} {OP_NAMES[op].split(' (')[0]} ({ok.length})
                </button>
              ))}
            </div>
          ) : (
            <p class="small muted">Na zaznaczonych działkach nie ma teraz możliwych zabiegów.</p>
          )}
        </div>
      )}

      {rows.length === 0 ? (
        <p class="empty">Brak działek w tym widoku.</p>
      ) : (
        <table class="table fields-table">
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  aria-label="Zaznacz wszystkie"
                  checked={allShown}
                  onChange={() =>
                    setSel(
                      allShown
                        ? selIds.filter((id) => !rows.includes(id))
                        : [...new Set([...selIds, ...rows])],
                    )
                  }
                />
              </th>
              <th>Działka</th>
              <th>Stan</th>
              <th>Zabiegi teraz</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((id) => {
              const wp = s.world.parcel(id);
              const st = s.state.parcels[id]!;
              const { ops, next } = info.get(id)!;
              const ph = knownPh(ctx, id);
              const grp = groupOf(ctx, id);
              return (
                <tr key={id} class={ui.selected.value === id ? 'sel' : ''}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Zaznacz działkę ${wp.nr}`}
                      checked={selIds.includes(id)}
                      onChange={() => toggle(id)}
                    />
                  </td>
                  <td>
                    <button class="link" title="Pokaż na mapie" onClick={() => show(id)}>
                      <b>{wp.nr}</b>
                    </button>
                    <div class="small muted">
                      {fmtHa(wp.areaHa)} · kl. {wp.soil}
                      {ph !== null && <> · pH {ph.toFixed(1)}</>}
                    </div>
                    <div class="small muted">
                      {(wp.distanceToFarmM / 1000).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} km
                      {st.lease && <span class="tag lease">dzierżawa</span>}
                      {grp && (
                        <span class="tag" title={grp.parcels.map((p) => s.world.parcel(p).nr).join(' + ')}>
                          {groupActive(ctx, grp) ? 'scalone' : 'scalanie'}
                        </span>
                      )}
                    </div>
                  </td>
                  <td>
                    <StateCell id={id} />
                    <JobCell id={id} />
                  </td>
                  <td>
                    <div class="ops compact">
                      {ops.map((op) => (
                        <button
                          key={op}
                          class={`small ${op === next ? 'primary' : ''}`}
                          title={`${OP_NAMES[op]}${op === next ? ' – zalecane teraz' : ''}${quick ? ' (szybka wysyłka)' : ''}`}
                          onClick={() => dispatch(id, op)}
                        >
                          {OP_ICON[op]} {OP_NAMES[op].split(' (')[0]}
                        </button>
                      ))}
                      {!ops.length && !st.busyJobId && <span class="small muted">—</span>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}
