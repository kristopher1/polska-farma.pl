import { env, useGameVersion } from '../app/store';
import { run } from '../app/session';
import { SPEEDS, TICKS_PER_DAY, type Speed } from '../core/time';
import { Icon } from './Icon';

/** Pionowa szyna prędkości gry (prawa krawędź): pauza, ×1…×100, przewijanie dób. */
export function SpeedRail() {
  useGameVersion();
  const sim = env.game!.sim;
  const s = sim.state;
  const setSpeed = (speed: Speed) => run({ type: 'SetSpeed', speed });
  const skip = (days: number) => {
    // przewijanie: N dób naprzód, lądujemy o 6:00 rano
    const target = Math.floor((s.clock.tick + days * TICKS_PER_DAY) / TICKS_PER_DAY) * TICKS_PER_DAY + 36;
    sim.advance(target - s.clock.tick);
  };
  const paused = s.clock.speed === 0;
  return (
    <aside class="speedrail" aria-label="Prędkość gry">
      <button
        class={`sr-play ${paused ? 'paused' : ''}`}
        title={paused ? 'Wznów (Spacja)' : 'Pauza (Spacja)'}
        onClick={() => setSpeed(paused ? 1 : 0)}
      >
        <Icon name={paused ? 'play' : 'pause'} size={20} />
      </button>
      <div class="sr-group">
        {SPEEDS.filter((sp) => sp !== 0).map((sp, i) => (
          <button
            key={sp}
            class={s.clock.speed === sp ? 'active' : ''}
            title={`Prędkość ×${sp} (klawisz ${i + 1})`}
            onClick={() => setSpeed(sp)}
          >
            ×{sp}
          </button>
        ))}
      </div>
      <div class="sr-sep" />
      <div class="sr-group">
        {[1, 3, 7].map((n) => (
          <button key={n} class="sr-skip" title={`Przewiń ${n} d.`} onClick={() => skip(n)}>
            <Icon name="skip" size={12} />
            {n}d
          </button>
        ))}
      </div>
    </aside>
  );
}
