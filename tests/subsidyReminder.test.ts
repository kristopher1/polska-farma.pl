import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY, tickToDate } from '../src/core/time';
import { newSim } from './helpers';

/** Przewija grę dzień po dniu i zbiera daty przypomnień (miesiąc.dzień). */
function remindersUntil(sim: ReturnType<typeof newSim>, month: number, day: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < 400; i++) {
    const ev = sim.advance(TICKS_PER_DAY);
    const d = tickToDate(sim.state.clock.tick);
    for (const e of ev) if (e.type === 'Reminder') out.push(`${d.month}.${d.day}`);
    if (d.month === month && d.day === day) break;
  }
  return out;
}

describe('przypomnienia o dopłatach', () => {
  it('start naboru, tydzień przed końcem i ostatni dzień', () => {
    const sim = newSim();
    expect(remindersUntil(sim, 5, 20)).toEqual(['3.15', '5.8', '5.15']);
    expect(sim.state.log.some((l) => l.text.includes('Ruszył nabór wniosków o dopłaty'))).toBe(true);
  });

  it('po złożeniu wniosku nie przypomina', () => {
    const sim = newSim();
    // gospodarstwo startowe ma < 1 ha – dokładamy działkę, żeby wniosek był możliwy
    const extra = Object.keys(sim.state.parcels).find(
      (id) =>
        sim.state.parcels[id]!.owner !== 'player' &&
        sim.world.parcel(id).landUse === 'arable' &&
        sim.world.parcel(id).areaHa > 0.5,
    )!;
    sim.state.parcels[extra]!.owner = 'player';
    expect(remindersUntil(sim, 3, 16)).toEqual(['3.15']);
    const r = sim.execute({ type: 'ApplySubsidy' });
    expect(r.ok ? '' : r.error).toBe('');
    expect(remindersUntil(sim, 5, 20)).toEqual([]);
  });
});
