import { useState } from 'preact/hooks';
import { env, useGameVersion } from '../app/store';
import { run } from '../app/session';
import {
  annuity,
  creditLimit,
  currentClaim,
  earlyRepayCost,
  farmedParcels,
  financeState,
  inSubsidyWindow,
  subsidyAmount,
  totalDebt,
} from '../core/systems/bank';
import { dayOfYearOf, MONTH_NAMES_GEN, tickToDate } from '../core/time';
import { fmtHa, fmtMoney } from './format';

const sim = () => env.game!.sim;
const pctx = () => ({ state: sim().state, content: sim().content, world: sim().world, events: [] });
const dm = (md: [number, number]) => `${md[1]}.${String(md[0]).padStart(2, '0')}`;

function Loans() {
  const ctx = pctx();
  const b = sim().content.balance.loans;
  const [kind, setKind] = useState<'working' | 'investment'>('investment');
  const prod = b[kind];
  const [amount, setAmount] = useState(20000);
  const [months, setMonths] = useState(60);
  const m = Math.max(prod.minMonths, Math.min(prod.maxMonths, months));
  const limit = creditLimit(ctx);
  const loans = financeState(ctx).loans;
  return (
    <>
      <h3>Kredyty</h3>
      <p class="small muted">
        Zdolność kredytowa: <b>{fmtMoney(limit)}</b> (połowa wartości ziemi, maszyn, budynków i stada minus
        zadłużenie {fmtMoney(totalDebt(ctx))}). Raty 1. dnia miesiąca; konto na minusie – odsetki karne{' '}
        {Math.round(b.overdraftRate * 100)}%.
      </p>
      {loans.map((l) => (
        <div key={l.id} class="bcard">
          <span class="bico">🏦</span>
          <div>
            <b>{b[l.kind].name}</b>{' '}
            <span class="small muted">
              · {(l.ratePerYear * 100).toFixed(1)}% · {fmtMoney(l.principal)}
            </span>
            <br />
            <span class="small muted">
              zostało {fmtMoney(l.balance)} · rata {fmtMoney(l.payment)} · jeszcze {l.monthsLeft} mies.
            </span>
          </div>
          <button
            class="small"
            onClick={() => {
              const cost = earlyRepayCost(ctx, l);
              if (confirm(`Spłacić kredyt teraz? Koszt ${fmtMoney(cost)} (z prowizją ${b.earlyFee * 100}%).`))
                run({ type: 'RepayLoan', loanId: l.id });
            }}
          >
            Spłać
          </button>
        </div>
      ))}
      <div class="choice-row">
        {(['working', 'investment'] as const).map((k) => (
          <button
            key={k}
            class={`choice ${kind === k ? 'active' : ''}`}
            onClick={() => {
              setKind(k);
              setMonths(k === 'working' ? 12 : 60);
            }}
          >
            <b>{b[k].name}</b>
            <span>
              {(b[k].rate * 100).toFixed(1)}% · {b[k].minMonths}–{b[k].maxMonths} mies.
            </span>
          </button>
        ))}
      </div>
      <div class="actions">
        <label class="small">
          Kwota{' '}
          <input
            type="number"
            min={b.minAmount}
            step="1000"
            value={amount}
            style={{ width: '100px' }}
            onInput={(e) => setAmount(Math.max(0, Math.round(+(e.target as HTMLInputElement).value)))}
          />
        </label>
        <label class="small">
          Okres (mies.){' '}
          <input
            type="number"
            min={prod.minMonths}
            max={prod.maxMonths}
            value={m}
            style={{ width: '64px' }}
            onInput={(e) => setMonths(Math.round(+(e.target as HTMLInputElement).value))}
          />
        </label>
        <span class="small muted">rata ok. {fmtMoney(annuity(amount, prod.rate, m))}/mies.</span>
        <button
          class="small primary"
          disabled={amount > limit || amount < b.minAmount}
          onClick={() => run({ type: 'TakeLoan', kind, amount, months: m })}
        >
          Weź kredyt
        </button>
      </div>
    </>
  );
}

function Subsidies() {
  const ctx = pctx();
  const b = sim().content.balance.subsidies;
  const year = tickToDate(sim().state.clock.tick).year;
  const claim = currentClaim(ctx);
  const parcels = claim?.parcels ?? farmedParcels(ctx);
  const est = subsidyAmount(ctx, parcels, year, false);
  const active = subsidyAmount(ctx, parcels, year, true);
  const open = inSubsidyWindow(ctx);
  // powód, dla którego wniosku nie da się teraz złożyć (pod przyciskiem)
  const md = (w: [number, number]) => `${w[1]} ${MONTH_NAMES_GEN[w[0] - 1]}`;
  const doy = tickToDate(sim().state.clock.tick).dayOfYear;
  const startDoy = dayOfYearOf(b.window[0][0], b.window[0][1]);
  const daysTo = (startDoy - doy + 365) % 365;
  const missing = b.minHa - est.ha;
  const blocker = !open
    ? doy < startDoy
      ? `Nabór wniosków rusza ${md(b.window[0])} – ${daysTo === 1 ? 'jutro' : `za ${daysTo} dni`}.`
      : `Nabór zakończył się ${md(b.window[1])}. Następny od ${md(b.window[0])} (za ${daysTo} dni).`
    : missing > 1e-9
      ? `Brakuje ${fmtHa(missing)} do minimum ${b.minHa} ha użytków rolnych – kup albo weź w dzierżawę działkę.`
      : null;
  return (
    <>
      <h3>Dopłaty obszarowe</h3>
      <p class="small muted">
        Wniosek od {dm(b.window[0])} do {dm(b.window[1])}, minimum {b.minHa} ha użytków rolnych. Stawki:
        podstawowa {fmtMoney(b.basicPerHa)}/ha, redystrybucyjna {fmtMoney(b.redistributivePerHa)}/ha (do{' '}
        {b.redistributiveMaxHa} ha), ekoschemat za obornik {fmtMoney(b.ecoManurePerHa)}/ha. Zaliczka{' '}
        {Math.round(b.advanceShare * 100)}% {dm(b.advanceDate)}, reszta {dm(b.finalDate)}. Działka bez żadnego
        zabiegu w roku nie dostaje dopłaty.
      </p>
      <table class="table">
        <tbody>
          <tr>
            <td>{claim ? 'Zgłoszone grunty' : 'Twoje użytki rolne'}</td>
            <td>
              {fmtHa(est.ha)}
              {est.ha < b.minHa && <span class="red"> – za mało (min. {b.minHa} ha)</span>}
            </td>
          </tr>
          <tr>
            <td>Szacowana dopłata {year}</td>
            <td>
              {fmtMoney(est.total)}{' '}
              {claim && active.total < est.total && (
                <span class="warn">(na dziś za uprawiane działki: {fmtMoney(active.total)})</span>
              )}
            </td>
          </tr>
          <tr>
            <td>Wniosek {year}</td>
            <td>
              {claim
                ? `złożony${claim.advancePaid ? ` · zaliczka ${fmtMoney(claim.advancePaid)}` : ''}${claim.finalPaid ? ' · rozliczony' : ''}`
                : open
                  ? 'nie złożony – trwa nabór'
                  : 'poza naborem'}
            </td>
          </tr>
        </tbody>
      </table>
      {!claim && (
        <>
          <button class="primary" disabled={!!blocker} onClick={() => run({ type: 'ApplySubsidy' })}>
            Złóż wniosek o dopłaty
          </button>
          {blocker && <p class="small warn">{blocker}</p>}
        </>
      )}
    </>
  );
}

export function BankPanel() {
  useGameVersion();
  return (
    <>
      <Subsidies />
      <Loans />
    </>
  );
}
