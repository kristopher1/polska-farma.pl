import { marginPerUnit } from '../core/systems/processing';
import { env, toast, ui, useGameVersion } from '../app/store';
import { run, setBuildMode } from '../app/session';
import type { BuildingDef, StorageKind } from '../core/content/schema';
import { capacity, findFreeSpot, machineSlots, STORAGE_NAMES, stored } from '../core/systems/buildings';
import { fmtAmount, fmtMoney } from './format';

const sim = () => env.game!.sim;
const pctx = () => ({ state: sim().state, content: sim().content, world: sim().world, events: [] });

function provides(def: BuildingDef): string {
  const p = def.provides;
  const out: string[] = [];
  if (p.machineSlots) out.push(`${p.machineSlots} miejsc na maszyny`);
  if (p.grain) out.push(`zboża ${p.grain} t`);
  if (p.roots) out.push(`okopowe ${p.roots} t`);
  if (p.hay) out.push(`siano ${p.hay} t`);
  if (p.fuel) out.push(`ON ${fmtAmount(p.fuel, 'l')}`);
  if (p.hens) out.push(`${p.hens} kur`);
  if (p.pigs) out.push(`${p.pigs} tuczników`);
  if (p.cows) out.push(`${p.cows} krów`);
  if (p.manure) out.push(`obornik ${p.manure} t`);
  const pr = def.process;
  if (pr)
    out.push(
      `przerób ${pr.ratePerDay} ${pr.unitLabel}/dzień → ` +
        pr.outputs.map((o) => sim().content.commodity(o.commodity).name.toLowerCase()).join(' + '),
    );
  if (def.shop) out.push(`sprzedaż bezpośrednia z narzutem ${Math.round((def.shop.premium - 1) * 100)}%`);
  return out.join(' · ');
}

/** Przetwórnia: surowiec, opłacalność po dzisiejszych cenach, wstrzymanie. */
function ProcessorControls({ id }: { id: string }) {
  const s = sim().state,
    c = sim().content;
  const b = s.buildings.find((x) => x.id === id)!;
  const def = c.building(b.defId);
  const ctx = pctx();
  const pr = def.process;
  return (
    <div class="small" onClick={(e) => e.stopPropagation()}>
      {pr && pr.inputs.length > 1 && (
        <select
          value={b.input ?? ''}
          onChange={(e) => {
            const v = (e.target as HTMLSelectElement).value;
            run({ type: 'SetProcessor', buildingId: id, input: v || null });
          }}
        >
          <option value="">najtańszy dostępny surowiec</option>
          {pr.inputs.map((i) => (
            <option key={i} value={i}>
              {c.commodity(i).name} (masz {fmtAmount(s.inventory[i] ?? 0, c.commodity(i).unit)})
            </option>
          ))}
        </select>
      )}
      {pr &&
        (() => {
          const inp = b.input ?? pr.inputs.find((i) => (s.inventory[i] ?? 0) > 0) ?? pr.inputs[0]!;
          const m = marginPerUnit(ctx, def, inp);
          const u = c.commodity(inp).unit;
          return (
            <div class="muted">
              1 {u} {c.commodity(inp).name.toLowerCase()}: skup {fmtMoney(m.raw)} → po przerobie{' '}
              <b class={m.value > m.raw ? 'green' : 'warn'}>{fmtMoney(m.value)}</b> · masz{' '}
              {fmtAmount(s.inventory[inp] ?? 0, u)}
            </div>
          );
        })()}
      <label>
        <input
          type="checkbox"
          checked={!b.paused}
          onChange={() => run({ type: 'SetProcessor', buildingId: id, paused: !b.paused })}
        />{' '}
        pracuje
      </label>
    </div>
  );
}

/** Pojemności magazynów i miejsca pod dachem (pulpit siedliska, także w magazynie). */
export function Capacities() {
  useGameVersion();
  const ctx = pctx();
  const kinds: StorageKind[] = ['grain', 'roots', 'hay', 'fuel', 'manure'];
  const slots = machineSlots(ctx);
  const machines = Object.keys(sim().state.machines).length;
  return (
    <table class="table caps">
      <tbody>
        {kinds.map((k) => {
          const cap = capacity(ctx, k),
            have = stored(ctx, k);
          const unit = k === 'fuel' ? 'l' : 't';
          if (k === 'manure' && cap === 0) return null;
          const pct = cap > 0 ? Math.min(100, (have / cap) * 100) : 100;
          return (
            <tr key={k}>
              <td>{STORAGE_NAMES[k]}</td>
              <td style={{ width: '45%' }}>
                <div class="bar">
                  <span style={{ width: `${pct}%`, background: pct >= 90 ? 'var(--red)' : undefined }} />
                </div>
              </td>
              <td class="small">
                {fmtAmount(have, unit)} / {fmtAmount(cap, unit)}
              </td>
            </tr>
          );
        })}
        <tr>
          <td>Maszyny pod dachem</td>
          <td>
            <div class="bar">
              <span
                style={{
                  width: `${machines ? Math.min(100, (slots / machines) * 100) : 100}%`,
                  background: slots < machines ? 'var(--red)' : undefined,
                }}
              />
            </div>
          </td>
          <td class="small">
            {Math.min(slots, machines)} / {machines}
            {slots < machines ? ' (reszta niszczeje na deszczu)' : ''}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

export function BuildPanel() {
  useGameVersion();
  const s = sim().state,
    c = sim().content;
  const ctx = pctx();
  const placing = ui.build.value;
  const start = (def: BuildingDef) => {
    if (!findFreeSpot(ctx, def.id, 0) && !findFreeSpot(ctx, def.id, 1)) {
      toast(`Na placu siedliska nie ma już miejsca na: ${def.name.toLowerCase()}.`, 'bad');
      return;
    }
    setBuildMode({ defId: def.id, rot: 0 });
    env.game?.renderer?.focus(sim().world.world.farm.center, 3.2);
  };
  const defs = c.buildings.filter((b) => !b.fixed);
  const mine = s.buildings ?? [];
  return (
    <>
      <p class="small muted">
        Plac siedliska to koniec działki z domem – budynki stawia się jeden za drugim wzdłuż pasa. Kliknij
        „Postaw”, wskaż miejsce na mapie (<kbd>R</kbd> obraca). Budowa trwa kilka dni, utrzymanie co miesiąc.
      </p>
      <h3>Pojemności</h3>
      <Capacities />
      <h3>Twoje budynki ({mine.length})</h3>
      {mine.map((b) => {
        const def = c.building(b.defId);
        const job = b.jobId ? s.jobs.find((j) => j.id === b.jobId) : null;
        const pct = job
          ? Math.round(((s.clock.tick - job.start) / Math.max(1, job.end - job.start)) * 100)
          : 100;
        return (
          <div
            key={b.id}
            class={`bcard ${ui.building.value === b.id ? 'sel' : ''}`}
            onClick={() => (ui.building.value = b.id)}
          >
            <span class="bico">{def.icon}</span>
            <div>
              <b>{def.name}</b>
              <br />
              <span class="small muted">{b.status === 'building' ? `🏗 budowa ${pct}%` : provides(def)}</span>
              {b.status === 'ready' && (def.process || def.shop) && <ProcessorControls id={b.id} />}
            </div>
            {!def.fixed && (
              <button
                class="small danger"
                onClick={(e) => {
                  e.stopPropagation();
                  const msg =
                    b.status === 'building'
                      ? `Przerwać budowę „${def.name}”? Wróci ${Math.round(c.balance.buildings.cancelRefund * 100)}% kosztu.`
                      : `Rozebrać „${def.name}”? Koszt ${fmtMoney(def.price * c.balance.buildings.demolishFactor)}.`;
                  if (confirm(msg)) run({ type: 'DemolishBuilding', buildingId: b.id });
                }}
              >
                {b.status === 'building' ? 'Przerwij' : 'Rozbierz'}
              </button>
            )}
          </div>
        );
      })}
      <h3>Katalog</h3>
      {defs.map((def) => (
        <div key={def.id} class={`bcard ${placing?.defId === def.id ? 'sel' : ''}`}>
          <span class="bico">{def.icon}</span>
          <div>
            <b>{def.name}</b>
            <br />
            <span class="small muted">
              {def.w * 2} × {def.h * 2} m · {provides(def)} · {def.buildDays} dni · utrzymanie{' '}
              {fmtMoney(def.price * def.maintenancePerYear)}/rok
            </span>
          </div>
          <button
            class="small primary"
            disabled={s.cash < def.price}
            onClick={() => (placing?.defId === def.id ? setBuildMode(null) : start(def))}
          >
            {placing?.defId === def.id ? 'Anuluj' : `Postaw · ${fmtMoney(def.price)}`}
          </button>
        </div>
      ))}
    </>
  );
}
