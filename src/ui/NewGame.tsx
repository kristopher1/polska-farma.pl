import { useState } from 'preact/hooks';
import { env, toast, ui } from '../app/store';
import { createNewGame } from '../app/session';
import { fmtMoney } from './format';
import { MachineIcon } from './MachineIcon';
import type { Difficulty } from '../core/state';

export function NewGame() {
  const c = env.content!;
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'normal' | 'god'>('normal');
  const [tractor, setTractor] = useState(c.starter.tractorChoices[0]!);
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [tutorial, setTutorial] = useState(true);
  const start = () => {
    if (name.trim().length < 2) return toast('Podaj nick (min. 2 znaki).', 'bad');
    createNewGame({ farmName: name.trim(), mode, tractorId: tractor, difficulty, tutorial });
  };
  return (
    <div class="screen">
      <div class="menu-card wide">
        <h2>Nowe gospodarstwo</h2>
        <label class="field">
          <span>Nick / nazwa gospodarstwa</span>
          <input
            value={name}
            maxLength={40}
            autoFocus
            onInput={(e) => setName((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => e.key === 'Enter' && start()}
            placeholder="np. Gospodarstwo Kowalskich"
          />
        </label>
        <h3>Tryb gry</h3>
        <div class="choice-row">
          <button class={`choice ${mode === 'normal' ? 'active' : ''}`} onClick={() => setMode('normal')}>
            <b>Normalny</b>
            <span>
              {fmtMoney(c.balance.difficulty[difficulty].startCash)} · 3 działki (0,90 ha) · ciągnik i
              podstawowy sprzęt
            </span>
          </button>
          <button class={`choice ${mode === 'god' ? 'active' : ''}`} onClick={() => setMode('god')}>
            <b>Tryb boga</b>
            <span>{fmtMoney(c.balance.startCash.god)} · wszystkie maszyny · pełny magazyn</span>
          </button>
        </div>
        <h3>Poziom trudności</h3>
        <div class="choice-row">
          {(['easy', 'normal', 'hard'] as const).map((d) => {
            const v = c.balance.difficulty[d];
            const pct = (x: number) => `${x >= 1 ? '+' : '−'}${Math.round(Math.abs(x - 1) * 100)}%`;
            return (
              <button
                key={d}
                class={`choice ${difficulty === d ? 'active' : ''}`}
                onClick={() => setDifficulty(d)}
              >
                <b>{v.name}</b>
                <span>
                  {d === 'normal'
                    ? 'plony i ceny bez zmian'
                    : `plony ${pct(v.yield)} · ceny skupu ${pct(v.sellPrice)}`}
                </span>
              </button>
            );
          })}
        </div>
        <label class="check">
          <input
            type="checkbox"
            checked={tutorial}
            onChange={(e) => setTutorial((e.target as HTMLInputElement).checked)}
          />{' '}
          Samouczek – poprowadzi od siedliska na pole 227
        </label>
        {mode === 'normal' && (
          <>
            <h3>Ciągnik startowy</h3>
            <div class="choice-row">
              {c.starter.tractorChoices.map((id) => {
                const d = c.machine(id);
                const n = c.brandModel(id);
                return (
                  <button
                    key={id}
                    class={`choice ${tractor === id ? 'active' : ''}`}
                    onClick={() => setTractor(id)}
                  >
                    <MachineIcon def={d} size={64} />
                    <b>
                      {n.brand} {n.model}
                    </b>
                    <span>
                      {d.powerHp} KM · {d.roadSpeedKmh} km/h · {d.fuelLph} l/h
                    </span>
                  </button>
                );
              })}
            </div>
            <p class="muted small">
              W zestawie: {c.starter.equipment.map((id) => c.machineName(id)).join(', ')}.
            </p>
          </>
        )}
        <div class="actions">
          <button onClick={() => (ui.phase.value = 'menu')}>Wróć</button>
          <button class="primary big" onClick={start}>
            Zaczynamy w Dworzyskach →
          </button>
        </div>
      </div>
    </div>
  );
}
