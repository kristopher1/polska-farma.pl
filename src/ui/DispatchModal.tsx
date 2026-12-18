import { useState } from 'preact/hooks';
import { env, toast, ui, useGameVersion } from '../app/store';
import { run } from '../app/session';
import { previewFieldWork } from '../core/commands';
import { OP_NAMES } from '../core/systems/jobs';
import { yieldPerHa } from '../core/systems/crops';
import { knownPh, phFactor, rotationFactor } from '../core/systems/agronomy';
import { freeCapacity, STORAGE_NAMES } from '../core/systems/buildings';
import { meadowMachineBlocker } from '../core/systems/meadow';
import { formatClock, formatDate, inWindow, tickToDate, MONTH_NAMES_GEN } from '../core/time';
import { fmtAmount, fmtHa, fmtHours, fmtMoney, fmtTicks } from './format';
import { busyUntil, drivers } from '../core/systems/workers';

/** Wysłanie zestawu (ciągnik + maszyna) na działkę z podglądem czasu, paliwa i materiałów. */
export function DispatchModal() {
  useGameVersion();
  const d = ui.dispatch.value;
  const g = env.game;
  if (!d || !g) return null;
  return (
    <Inner
      key={`${d.parcelId}|${d.op}|${d.batch?.length ?? 0}`}
      parcelId={d.parcelId}
      op={d.op}
      batch={d.batch}
    />
  );
}

function Inner({
  parcelId,
  op,
  batch,
}: {
  parcelId: string;
  op: NonNullable<typeof ui.dispatch.value>['op'];
  batch?: string[];
}) {
  const sim = env.game!.sim;
  const c = sim.content;
  const machines = Object.values(sim.state.machines);
  const implementsFor = machines.filter((m) => c.machine(m.defId).operations.includes(op));
  const tractors = machines.filter((m) => c.machine(m.defId).category === 'tractor');
  const free = <T extends { busyJobId: string | null }>(xs: T[]) => xs.find((x) => !x.busyJobId) ?? xs[0];
  // na łące domyślnie maszyna pasująca do stanu (np. TUR do bel okrągłych, prasa zwijająca do mokrej trawy)
  const ctx0 = { state: sim.state, content: c, world: sim.world, events: [] };
  const fitting =
    sim.world.parcel(parcelId).landUse === 'meadow'
      ? implementsFor.filter((m) => !meadowMachineBlocker(ctx0, parcelId, op, c.machine(m.defId)))
      : implementsFor;
  const [implId, setImpl] = useState(free(fitting)?.id ?? free(implementsFor)?.id ?? '');
  const iDef = implId ? c.machine(sim.state.machines[implId]!.defId) : null;
  const okTractors = tractors.filter((t) => (c.machine(t.defId).powerHp ?? 0) >= (iDef?.requiredHp ?? 0));
  const [trId, setTr] = useState(free(okTractors)?.id ?? free(tractors)?.id ?? '');
  const doy = tickToDate(sim.state.clock.tick).dayOfYear;
  const crops = c.crops.filter((x) => x.id !== 'grass');
  const [cropId, setCrop] = useState(
    crops.find((x) => inWindow(doy, x.sowWindow[0], x.sowWindow[1]))?.id ?? crops[0]!.id,
  );
  const [dest, setDest] = useState<'store' | 'sell'>('store');
  const [workerId, setWorker] = useState<string>(''); // '' = najwcześniej wolny
  const ctxD = { state: sim.state, content: c, world: sim.world, events: [] };
  const driverList = drivers(ctxD);
  const cmd = {
    type: 'DispatchFieldWork' as const,
    parcelId,
    op,
    tractorId: iDef?.selfPropelled ? null : trId || null,
    implementId: implId || null,
    cropId,
    destination: dest,
    // zajęte maszyny nie blokują – praca ustawi się w kolejce po ich bieżącym zadaniu
    queue: true,
    workerId: workerId || null,
  };
  const pv = previewFieldWork({ state: sim.state, content: c, world: sim.world, events: [] }, cmd);
  const close = () => (ui.dispatch.value = null);
  const go = () => {
    if (!batch) {
      if (run(cmd)) close();
      return;
    }
    let n = 0;
    for (const id of batch) {
      if (!run({ ...cmd, parcelId: id })) break;
      n++;
    }
    if (n) {
      toast(
        `Zaplanowano ${OP_NAMES[op].toLowerCase()} na ${n} z ${batch.length} działek – po kolei.`,
        'good',
      );
      close();
    }
  };
  const batchArea = batch?.reduce((a, id) => a + sim.world.parcel(id).areaHa, 0) ?? 0;
  const wp = sim.world.parcel(parcelId);
  const mname = (id: string) => c.machineName(sim.state.machines[id]!.defId);
  const win = (w: [number, number]) => `${w[1]} ${MONTH_NAMES_GEN[w[0] - 1]}`;
  return (
    <div class="modal-bg" onClick={(e) => e.target === e.currentTarget && close()}>
      <div class="modal">
        <h2>
          {OP_NAMES[op]} · działka {wp.nr}
        </h2>
        <p class="muted small">
          {fmtHa(wp.areaHa)} · {wp.lengthM.toFixed(0)} ×{' '}
          {wp.widthM.toLocaleString('pl-PL', { maximumFractionDigits: 1 })} m · dojazd{' '}
          {(wp.distanceToFarmM / 1000).toLocaleString('pl-PL', { maximumFractionDigits: 2 })} km
        </p>
        {implementsFor.length === 0 ? (
          <p class="notice bad">Nie masz maszyny do tego zabiegu – kup ją w sklepie.</p>
        ) : (
          <label class="field">
            <span>Maszyna</span>
            <select value={implId} onChange={(e) => setImpl((e.target as HTMLSelectElement).value)}>
              {implementsFor.map((m) => {
                const md = c.machine(m.defId);
                return (
                  <option key={m.id} value={m.id}>
                    {mname(m.id)} · {md.workWidthM ?? '–'} m
                    {md.requiredHp ? ` · min ${md.requiredHp} KM` : ''}
                    {m.busyJobId ? ' (zajęta)' : ''}
                  </option>
                );
              })}
            </select>
          </label>
        )}
        {driverList.length > 1 && (
          <label class="field">
            <span>Kierowca</span>
            <select value={workerId} onChange={(e) => setWorker((e.target as HTMLSelectElement).value)}>
              <option value="">Najwcześniej wolny</option>
              {driverList.map((d) => {
                const busy = busyUntil(ctxD, d.id) - sim.state.clock.tick;
                return (
                  <option key={d.id} value={d.id}>
                    {d.name} · szybkość {Math.round(d.skill * 100)}%
                    {busy > 0 ? ` (zajęty ${fmtTicks(busy)})` : ''}
                  </option>
                );
              })}
            </select>
          </label>
        )}
        {iDef && !iDef.selfPropelled && (
          <label class="field">
            <span>Ciągnik</span>
            <select value={trId} onChange={(e) => setTr((e.target as HTMLSelectElement).value)}>
              {tractors.map((t) => {
                const td = c.machine(t.defId);
                const weak = (td.powerHp ?? 0) < (iDef.requiredHp ?? 0);
                return (
                  <option key={t.id} value={t.id} disabled={weak}>
                    {mname(t.id)} · {td.powerHp} KM · stan {Math.round(t.condition)}%
                    {weak ? ' (za słaby)' : ''}
                    {t.busyJobId ? ' (zajęty)' : ''}
                  </option>
                );
              })}
            </select>
          </label>
        )}
        {op === 'sow' && (
          <label class="field">
            <span>Uprawa</span>
            <select value={cropId} onChange={(e) => setCrop((e.target as HTMLSelectElement).value)}>
              {crops.map((x) => {
                const ok = inWindow(doy, x.sowWindow[0], x.sowWindow[1]);
                const rot = rotationFactor(ctx0, parcelId, x).f;
                return (
                  <option key={x.id} value={x.id}>
                    {x.name} · siew {win(x.sowWindow[0])} – {win(x.sowWindow[1])}
                    {ok ? ' ✓ teraz' : ''}
                    {rot !== 1
                      ? ` · przedplon ${rot > 1 ? '+' : '−'}${Math.round(Math.abs(rot - 1) * 100)}%`
                      : ''}
                  </option>
                );
              })}
            </select>
          </label>
        )}
        {op === 'sow' && <AgroHint parcelId={parcelId} cropId={cropId} />}
        {op === 'harvest' && dest === 'store' && <HarvestSpace parcelId={parcelId} />}
        {op === 'harvest' && (
          <div class="choice-row">
            <button class={`choice ${dest === 'store' ? 'active' : ''}`} onClick={() => setDest('store')}>
              <b>🏚 Do magazynu</b>
              <span>sprzedasz później w skupie</span>
            </button>
            <button class={`choice ${dest === 'sell' ? 'active' : ''}`} onClick={() => setDest('sell')}>
              <b>💰 Od razu do skupu</b>
              <span>po dzisiejszej cenie</span>
            </button>
          </div>
        )}
        {pv.ok ? (
          <table class="kv plan">
            <tbody>
              <tr>
                <td>{op === 'wrap' || op === 'collect' ? 'Bele' : 'Przejazdy'}</td>
                <td>
                  {op === 'wrap' || op === 'collect'
                    ? `${sim.state.parcels[parcelId]!.meadow?.bales?.count ?? 0} szt.`
                    : `${pv.plan.passes} × ${wp.lengthM.toFixed(0)} m`}
                </td>
              </tr>
              {pv.startAt > sim.state.clock.tick && (
                <tr>
                  <td>Start</td>
                  <td>
                    <b class="warn">w kolejce</b> – {formatDate(pv.startAt)} {formatClock(pv.startAt)}, po
                    bieżącej pracy maszyn albo kierowcy
                  </td>
                </tr>
              )}
              {batch && (
                <tr>
                  <td>Działki</td>
                  <td>
                    <b>{batch.length}</b> po kolei · razem {fmtHa(batchArea)}{' '}
                    <span class="muted">(poniżej plan pierwszej)</span>
                  </td>
                </tr>
              )}
              <tr>
                <td>Kierowca</td>
                <td>
                  {pv.driver.name}
                  {pv.driver.skill !== 1 && (
                    <span class="muted">
                      {' '}
                      · praca {pv.driver.skill > 1 ? 'szybciej' : 'wolniej'} (
                      {Math.round(pv.driver.skill * 100)}%)
                    </span>
                  )}
                </td>
              </tr>
              <tr>
                <td>Dojazd</td>
                <td>{fmtHours(pv.plan.travelH)} w jedną stronę</td>
              </tr>
              <tr>
                <td>Praca</td>
                <td>
                  {fmtHours(pv.plan.workH)}
                  {pv.plan.refillH > 0 ? ` + ${fmtHours(pv.plan.refillH)} (uzupełnianie / rozładunek)` : ''}
                </td>
              </tr>
              <tr>
                <td>Paliwo</td>
                <td>
                  {pv.plan.fuelL} l{pv.plan.fuelFromTankL > 0 && ` · ze zbiornika ${pv.plan.fuelFromTankL} l`}
                  {pv.plan.fuelFromStationL > 0 && (
                    <span class="warn">
                      {' '}
                      · na stacji {pv.plan.fuelFromStationL} l za {fmtMoney(pv.plan.fuelCost)}
                    </span>
                  )}
                </td>
              </tr>
              <tr>
                <td>Awaria</td>
                <td class={pv.breakdownRisk >= 0.15 ? 'warn' : ''}>
                  ryzyko {Math.max(1, Math.round(pv.breakdownRisk * 100))}%
                  <span class="muted"> (stan techniczny, wiek i przebieg zestawu)</span>
                </td>
              </tr>
              {pv.plan.inputs.map((i) => {
                const cd = c.commodity(i.commodity);
                return (
                  <tr key={i.commodity}>
                    <td>Zużycie</td>
                    <td>
                      {cd.name}: {fmtAmount(i.amount, cd.unit)}{' '}
                      <span class="muted">
                        (masz {fmtAmount(sim.state.inventory[i.commodity] ?? 0, cd.unit)})
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p class="notice bad">{pv.error}</p>
        )}
        <div class="actions">
          <button onClick={close}>Anuluj</button>
          <button class="primary" disabled={!pv.ok} onClick={go}>
            {batch
              ? `Zaplanuj ${batch.length} działek`
              : pv.ok && pv.startAt > sim.state.clock.tick
                ? 'Zaplanuj'
                : 'Wyślij zestaw'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Ostrzeżenie: szacowany plon nie zmieści się w magazynie (nadwyżka pojedzie do skupu taniej). */
function HarvestSpace({ parcelId }: { parcelId: string }) {
  const sim = env.game!.sim;
  // kopia stanu RNG: szacunek plonu nie może zmieniać przebiegu gry
  const state = { ...sim.state, rng: [...sim.state.rng] as typeof sim.state.rng };
  const ctx = { state, content: sim.content, world: sim.world, events: [] };
  const crop = sim.state.parcels[parcelId]?.crop;
  if (!crop) return null;
  const cd = sim.content.commodity(sim.content.crop(crop.cropId).commodity);
  if (!cd.storage) return null;
  const est = yieldPerHa(ctx, parcelId, crop) * sim.world.parcel(parcelId).areaHa;
  const free = Math.max(0, freeCapacity(ctx, cd.storage));
  if (est <= free) return null;
  return (
    <p class="notice bad">
      Magazyn ({STORAGE_NAMES[cd.storage].toLowerCase()}) ma wolne {fmtAmount(free, 't')}, a plon to ok.{' '}
      {fmtAmount(est, 't')}. Nadwyżka pojedzie prosto do skupu po{' '}
      {Math.round(sim.content.balance.buildings.overflowSellFactor * 100)}% ceny.
    </p>
  );
}

/** Podpowiedź agronomiczna przy siewie: przedplon i znany odczyn. */
function AgroHint({ parcelId, cropId }: { parcelId: string; cropId: string }) {
  const sim = env.game!.sim;
  const ctx = { state: sim.state, content: sim.content, world: sim.world, events: [] };
  const crop = sim.content.crop(cropId);
  const rot = rotationFactor(ctx, parcelId, crop);
  const ph = knownPh(ctx, parcelId);
  const pf = ph !== null ? phFactor(ctx, crop, ph) : null;
  const pctS = (f: number) => `${f >= 1 ? '+' : '−'}${Math.round(Math.abs(f - 1) * 100)}%`;
  return (
    <p class="small muted">
      Płodozmian: <span class={rot.f < 1 ? 'warn' : rot.f > 1 ? 'green' : ''}>{rot.why}</span>
      {rot.f !== 1 && ` (${pctS(rot.f)} plonu)`}.{' '}
      {ph === null
        ? `Odczyn nieznany – ${crop.name.toLowerCase()} lubi pH ${crop.phRange[0]}–${crop.phRange[1]}.`
        : `pH ${ph.toFixed(1)}, optimum ${crop.phRange[0]}–${crop.phRange[1]}` +
          (pf! < 1 ? ` – plon ${pctS(pf!)}, zwapnuj działkę.` : ' – w normie.')}
    </p>
  );
}
