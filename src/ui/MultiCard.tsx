import { env, ui, useGameVersion } from '../app/store';
import { run } from '../app/session';
import { fieldOpBlocker } from '../core/commands';
import type { Operation } from '../core/content/schema';
import { OP_NAMES } from '../core/systems/jobs';
import { fmtHa, fmtMoney } from './format';
import { consolidationBlocker, consolidationCost } from '../core/systems/consolidation';

const OPS: Operation[] = [
  'plough',
  'cultivate',
  'sow',
  'fertilize',
  'manure',
  'lime',
  'spray',
  'harvest',
  'mow',
  'ted',
  'rake',
  'bale',
  'wrap',
  'collect',
];

/** Karta zaznaczenia wielu działek: podsumowanie, zabieg na wszystkich po kolei, zakup hurtem. */
export function MultiCard() {
  useGameVersion();
  const ids = ui.multi.value;
  const g = env.game;
  if (!g || ids.length < 2) return null;
  const sim = g.sim;
  const ctx = { state: sim.state, content: sim.content, world: sim.world, events: [] };
  const area = ids.reduce((a, id) => a + sim.world.parcel(id).areaHa, 0);
  const forSale = ids.filter(
    (id) => sim.state.parcels[id]!.owner !== 'player' && sim.state.parcels[id]!.forSale,
  );
  const price = forSale.reduce((a, id) => a + sim.state.parcels[id]!.askPrice, 0);
  // zabiegi możliwe teraz na co najmniej jednej z zaznaczonych działek
  const ops = OPS.map((op) => ({ op, ok: ids.filter((id) => !fieldOpBlocker(ctx, id, op)) })).filter(
    (x) => x.ok.length,
  );
  const clear = () => {
    ui.multi.value = [];
    g.renderer?.setMulti([]);
  };
  return (
    <aside class="card parcel-card">
      <div class="row">
        <h3>Zaznaczono {ids.length} działek</h3>
        <button class="icon" title="Wyczyść zaznaczenie" onClick={clear}>
          ✕
        </button>
      </div>
      <p class="small">
        Razem <b>{fmtHa(area)}</b> · nr {ids.map((id) => sim.world.parcel(id).nr).join(', ')}
      </p>
      <p class="small muted">Shift + klik dodaje lub usuwa działkę z zaznaczenia.</p>
      {ops.length > 0 && (
        <>
          <h3>Zabieg po kolei</h3>
          <div class="ops">
            {ops.map(({ op, ok }) => (
              <button
                key={op}
                class="primary"
                title={`Jeden zestaw obrobi działki kolejno (${ok.length} z ${ids.length})`}
                onClick={() => (ui.dispatch.value = { parcelId: ok[0]!, op, batch: ok })}
              >
                {OP_NAMES[op].split(' (')[0]} ({ok.length})
              </button>
            ))}
          </div>
        </>
      )}
      {ids.every((id) => sim.state.parcels[id]!.owner === 'player') && (
        <div class="buy">
          <p class="small">
            {consolidationBlocker(ctx, ids) ?? (
              <>
                Scalenie w jedno pole: <b>{fmtMoney(consolidationCost(ctx, ids.length))}</b>, geodeta ok.{' '}
                {sim.content.balance.village.consolidationDays} dni
              </>
            )}
          </p>
          <button
            class="primary"
            disabled={!!consolidationBlocker(ctx, ids)}
            onClick={() => run({ type: 'Consolidate', parcelIds: ids })}
          >
            Scal działki
          </button>
        </div>
      )}
      {forSale.length > 0 && (
        <div class="buy">
          <p>
            Na sprzedaż: {forSale.length} dz. za <b>{fmtMoney(price)}</b>
          </p>
          <button
            class="primary"
            onClick={() => {
              for (const id of forSale) if (!run({ type: 'BuyParcel', parcelId: id })) break;
            }}
          >
            Kup wszystkie
          </button>
        </div>
      )}
    </aside>
  );
}
