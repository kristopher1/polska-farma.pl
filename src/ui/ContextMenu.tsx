import { env, ui, useGameVersion } from '../app/store';
import { run } from '../app/session';
import { fieldOpBlocker } from '../core/commands';
import type { Operation } from '../core/content/schema';
import { OP_NAMES } from '../core/systems/jobs';
import { fmtMoney } from './format';

const FIELD: Operation[] = ['manure', 'lime', 'plough', 'cultivate', 'sow', 'fertilize', 'spray', 'harvest'];
const MEADOW: Operation[] = ['mow', 'ted', 'rake', 'bale', 'wrap', 'collect'];

/** Menu kontekstowe działki (prawy przycisk myszy): dostępne zabiegi, zakup, dzierżawa. */
export function ContextMenu() {
  useGameVersion();
  const c = ui.context.value;
  const g = env.game;
  if (!c || !g) return null;
  const sim = g.sim;
  const wp = sim.world.parcel(c.parcelId);
  const st = sim.state.parcels[c.parcelId]!;
  const ctx = { state: sim.state, content: sim.content, world: sim.world, events: [] };
  const close = () => (ui.context.value = null);
  const open = () => {
    ui.selected.value = c.parcelId;
    g.renderer?.select(c.parcelId);
    close();
  };
  const ops =
    st.owner === 'player' ? (wp.landUse === 'meadow' ? MEADOW : wp.landUse === 'arable' ? FIELD : []) : [];
  const avail = ops.filter((op) => !fieldOpBlocker(ctx, c.parcelId, op));
  const x = Math.min(c.x, window.innerWidth - 230),
    y = Math.min(c.y, window.innerHeight - 280);
  return (
    <>
      <div class="ctx-bg" onClick={close} onContextMenu={(e) => (e.preventDefault(), close())} />
      <div class="ctx-menu card" style={{ left: `${x}px`, top: `${y}px` }}>
        <div class="ctx-title">
          Działka <b>{wp.nr}</b>
        </div>
        <button onClick={open}>📋 Karta działki</button>
        {avail.map((op) => (
          <button
            key={op}
            onClick={() => {
              ui.dispatch.value = { parcelId: c.parcelId, op };
              close();
            }}
          >
            ▸ {OP_NAMES[op].split(' (')[0]}
          </button>
        ))}
        {ops.length > 0 && !avail.length && (
          <div class="small muted ctx-note">Brak zabiegów do wykonania teraz.</div>
        )}
        {st.owner !== 'player' && st.forSale && (
          <button
            onClick={() => {
              if (run({ type: 'BuyParcel', parcelId: c.parcelId })) close();
            }}
          >
            💰 Kup za {fmtMoney(st.askPrice)}
          </button>
        )}
        {st.owner !== 'player' && st.leaseOffer > 0 && (
          <button
            onClick={() => {
              if (run({ type: 'LeaseParcel', parcelId: c.parcelId })) close();
            }}
          >
            📝 Dzierżawa {fmtMoney(st.leaseOffer)}/rok
          </button>
        )}
        <button
          onClick={() => {
            g.renderer?.focus(wp.centroid, 2.5);
            close();
          }}
        >
          🔍 Pokaż z bliska
        </button>
      </div>
    </>
  );
}
