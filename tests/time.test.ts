import { describe, expect, it } from 'vitest';
import {
  dateToTick,
  inWindow,
  dayOfYearOf,
  tickToDate,
  TICKS_PER_DAY,
  TICKS_PER_YEAR,
} from '../src/core/time';

describe('zegar i kalendarz', () => {
  it('tick = 10 min, doba = 144 ticki, rok = 365 dni', () => {
    expect(TICKS_PER_DAY).toBe(144);
    expect(TICKS_PER_YEAR).toBe(144 * 365);
  });
  it('konwersja daty w obie strony', () => {
    const t = dateToTick(2, 3, 1, 6);
    expect(tickToDate(t)).toMatchObject({ year: 2, month: 3, day: 1, hour: 6, minute: 0 });
    expect(tickToDate(dateToTick(1, 12, 31, 23) + 5)).toMatchObject({
      month: 12,
      day: 31,
      hour: 23,
      minute: 50,
    });
    expect(tickToDate(dateToTick(1, 12, 31, 23) + 6)).toMatchObject({ year: 2, month: 1, day: 1, hour: 0 });
  });
  it('dni sprzed startu gry nie psują daty', () => {
    expect(tickToDate(-TICKS_PER_DAY)).toMatchObject({ month: 12, day: 31 });
  });
  it('okno siewu przez Nowy Rok', () => {
    expect(inWindow(dayOfYearOf(1, 5), [12, 1], [1, 31])).toBe(true);
    expect(inWindow(dayOfYearOf(3, 5), [12, 1], [1, 31])).toBe(false);
  });
});
