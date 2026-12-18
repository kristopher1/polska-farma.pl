import { env, useGameVersion } from '../app/store';
import { run } from '../app/session';
import type { Worker } from '../core/state';
import { laborFactor, laborNeed } from '../core/systems/animals';
import {
  animalCareHours,
  busyUntil,
  fireCost,
  hireCost,
  OWNER_ID,
  workersState,
} from '../core/systems/workers';
import { formatDate, tickToDate } from '../core/time';
import { fmtMoney, fmtTicks } from './format';

const sim = () => env.game!.sim;
const pctx = () => ({ state: sim().state, content: sim().content, world: sim().world, events: [] });
const pct = (x: number) => `${Math.round(x * 100)}%`;

function traits(w: Worker): string {
  const care = w.care < 0.9 ? 'staranny' : w.care > 1.1 ? 'niedbały' : 'przeciętnie staranny';
  return w.role === 'driver'
    ? `szybkość ${pct(w.skill)} · ${care} (awarie ×${w.care.toFixed(2)})`
    : `wydajność ${pct(w.skill)} · ${Math.round(sim().content.balance.workers.workerAnimalHours * w.skill * 10) / 10} h obsługi/dzień`;
}

function wageText(w: Worker): string {
  return w.contract === 'permanent' ? `${fmtMoney(w.wage)}/mies.` : `${fmtMoney(w.wage)}/dzień × ${w.days} d`;
}

export function WorkersPanel() {
  useGameVersion();
  const ctx = pctx();
  const s = sim().state;
  const ws = workersState(ctx);
  const now = s.clock.tick;
  const day = tickToDate(now).day;
  const need = laborNeed(ctx);
  const have = animalCareHours(ctx);
  const ownerBusy = busyUntil(ctx, OWNER_ID);
  return (
    <>
      <p class="small muted">
        Każdy zestaw w polu prowadzi kierowca – na start tylko Ty. Kolejne zestawy czekają w kolejce, aż ktoś
        się zwolni. Oborowi obsługują zwierzęta. Pensje stałe 1. dnia miesiąca, umowy sezonowe płatne z góry.
      </p>
      <table class="table">
        <tbody>
          <tr>
            <td>Kierowcy</td>
            <td>
              {1 +
                ws.staff.filter((w) => w.role === 'driver' && (w.untilTick === null || w.untilTick > now))
                  .length}
            </td>
          </tr>
          <tr>
            <td>Obsługa zwierząt</td>
            <td class={laborFactor(ctx) < 1 ? 'red' : ''}>
              {have.toFixed(1)} h / potrzeba {need.toFixed(1)} h dziennie
              {laborFactor(ctx) < 1 && ` – brak rąk do pracy (wydajność ${pct(laborFactor(ctx))})`}
            </td>
          </tr>
        </tbody>
      </table>
      <h3>Zespół</h3>
      <div class="bcard">
        <span class="bico">🧑‍🌾</span>
        <div>
          <b>Ty (gospodarz)</b>
          <br />
          <span class="small muted">
            kierowca i {sim().content.balance.workers.ownerAnimalHours} h obsługi zwierząt dziennie ·{' '}
            {ownerBusy > now ? `zajęty jeszcze ${fmtTicks(ownerBusy - now)}` : 'wolny'}
          </span>
        </div>
        <span />
      </div>
      {ws.staff.map((w) => {
        const busy = busyUntil(ctx, w.id);
        return (
          <div key={w.id} class="bcard">
            <span class="bico">{w.role === 'driver' ? '🚜' : '🐄'}</span>
            <div>
              <b>{w.name}</b>{' '}
              <span class="small muted">· {w.role === 'driver' ? 'kierowca' : 'oborowy'}</span>
              <br />
              <span class="small muted">
                {traits(w)} · {wageText(w)}
                {w.untilTick !== null && ` · do ${formatDate(w.untilTick)}`}
                {w.role === 'driver' && (busy > now ? ` · zajęty ${fmtTicks(busy - now)}` : ' · wolny')}
              </span>
            </div>
            <button
              class="small danger"
              onClick={() => {
                const cost = fireCost(ctx, w);
                if (confirm(`Zwolnić ${w.name}?${cost ? ` Odprawa ${fmtMoney(cost)}.` : ''}`))
                  run({ type: 'FireWorker', workerId: w.id });
              }}
            >
              Zwolnij
            </button>
          </div>
        );
      })}
      <h3>
        Rynek pracy <span class="small muted">· nowi kandydaci co tydzień</span>
      </h3>
      {ws.candidates.length === 0 && <p class="empty">Brak kandydatów – zajrzyj za kilka dni.</p>}
      {ws.candidates.map((w) => (
        <div key={w.id} class="bcard">
          <span class="bico">{w.role === 'driver' ? '🚜' : '🐄'}</span>
          <div>
            <b>{w.name}</b>{' '}
            <span class="small muted">
              · {w.role === 'driver' ? 'kierowca' : 'oborowy'} ·{' '}
              {w.contract === 'permanent' ? 'umowa stała' : 'sezonowo'}
            </span>
            <br />
            <span class="small muted">
              {traits(w)} · {wageText(w)}
            </span>
          </div>
          <button class="small primary" onClick={() => run({ type: 'HireWorker', candidateId: w.id })}>
            Zatrudnij · {fmtMoney(hireCost(ctx, w, day))}
          </button>
        </div>
      ))}
    </>
  );
}
