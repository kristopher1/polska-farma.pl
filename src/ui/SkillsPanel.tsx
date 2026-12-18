import { env, useGameVersion } from '../app/store';
import { run } from '../app/session';
import { freePoints, level, perkBlocker, skillsState, xpForLevel } from '../core/systems/skills';

const sim = () => env.game!.sim;
const pctx = () => ({ state: sim().state, content: sim().content, world: sim().world, events: [] });

export function SkillsPanel() {
  useGameVersion();
  const ctx = pctx();
  const c = sim().content;
  const s = skillsState(ctx);
  const l = level(ctx);
  const lo = xpForLevel(ctx, l),
    hi = xpForLevel(ctx, l + 1);
  const pts = freePoints(ctx);
  return (
    <>
      <p>
        Poziom gospodarza: <b>{l}</b> · doświadczenie {Math.floor(s.xp)} / {hi} ·{' '}
        <b class={pts > 0 ? 'green' : ''}>wolne punkty: {pts}</b>
      </p>
      <div class="bar">
        <div style={{ width: `${Math.min(100, ((s.xp - lo) / Math.max(1, hi - lo)) * 100)}%` }} />
      </div>
      <p class="small muted">
        Doświadczenie zdobywasz za prace polowe (za każdy hektar), sprzedaż płodów i przetwórstwo. Każdy
        poziom to punkt na umiejętność; kolejny stopień gałęzi wymaga poprzedniego.
      </p>
      {Object.entries(c.skills.branches).map(([br, name]) => (
        <div key={br}>
          <h3>{name}</h3>
          {c.skills.perks
            .filter((p) => p.branch === br)
            .sort((a, b) => a.tier - b.tier)
            .map((p) => {
              const owned = s.perks.includes(p.id);
              const block = perkBlocker(ctx, p);
              return (
                <div key={p.id} class={`bcard ${owned ? 'sel' : ''}`}>
                  <span class="bico">{owned ? '✅' : ['①', '②', '③'][p.tier - 1]}</span>
                  <div>
                    <b>{p.name}</b>
                    <br />
                    <span class="small muted">{p.desc}</span>
                  </div>
                  {!owned && (
                    <button
                      class="small primary"
                      disabled={!!block}
                      title={block ?? ''}
                      onClick={() => run({ type: 'LearnPerk', perkId: p.id })}
                    >
                      Naucz się
                    </button>
                  )}
                </div>
              );
            })}
        </div>
      ))}
    </>
  );
}
