/**
 * Zegar gry. Jedna jednostka czasu w całej symulacji: tick = 10 minut gry.
 * Kalendarz rzeczywisty: 365 dni (bez lat przestępnych), prawdziwe długości miesięcy.
 * tick 0 = 1 stycznia roku 1, godz. 00:00.
 */
export type Tick = number;
export const TICK_MINUTES = 10;
export const TICKS_PER_HOUR = 60 / TICK_MINUTES;
export const TICKS_PER_DAY = 24 * TICKS_PER_HOUR; // 144
export const DAYS_PER_YEAR = 365;
export const TICKS_PER_YEAR = TICKS_PER_DAY * DAYS_PER_YEAR;
/** Przy prędkości ×1 doba gry trwa 10 minut realnych. */
export const REAL_MS_PER_TICK_X1 = (10 * 60 * 1000) / TICKS_PER_DAY;
export const SPEEDS = [0, 1, 3, 10, 30, 100] as const;
export type Speed = (typeof SPEEDS)[number];

export const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export const MONTH_NAMES_GEN = [
  'stycznia',
  'lutego',
  'marca',
  'kwietnia',
  'maja',
  'czerwca',
  'lipca',
  'sierpnia',
  'września',
  'października',
  'listopada',
  'grudnia',
];
const MONTH_START: number[] = MONTH_DAYS.reduce<number[]>((acc, _d, i) => {
  acc.push(i === 0 ? 0 : acc[i - 1]! + MONTH_DAYS[i - 1]!);
  return acc;
}, []);

export interface GameDate {
  year: number; // od 1
  month: number; // 1-12
  day: number; // 1-31
  hour: number;
  minute: number;
  dayOfYear: number; // 0-364
  dayIndex: number; // dni od początku gry (absolutnie)
}

export function dayOfYearOf(month: number, day: number): number {
  return MONTH_START[month - 1]! + day - 1;
}

export function tickToDate(tick: Tick): GameDate {
  const dayIndex = Math.floor(tick / TICKS_PER_DAY);
  const year = Math.floor(dayIndex / DAYS_PER_YEAR) + 1;
  const dayOfYear = ((dayIndex % DAYS_PER_YEAR) + DAYS_PER_YEAR) % DAYS_PER_YEAR; // działa też dla dni sprzed startu
  const tickInDay = ((tick % TICKS_PER_DAY) + TICKS_PER_DAY) % TICKS_PER_DAY;
  let month = 12;
  for (let m = 1; m <= 12; m++) {
    if (dayOfYear < MONTH_START[m - 1]! + MONTH_DAYS[m - 1]!) {
      month = m;
      break;
    }
  }
  const minuteOfDay = tickInDay * TICK_MINUTES;
  return {
    year,
    month,
    day: dayOfYear - MONTH_START[month - 1]! + 1,
    hour: Math.floor(minuteOfDay / 60),
    minute: minuteOfDay % 60,
    dayOfYear,
    dayIndex,
  };
}

export function dateToTick(year: number, month: number, day: number, hour = 0): Tick {
  return ((year - 1) * DAYS_PER_YEAR + dayOfYearOf(month, day)) * TICKS_PER_DAY + hour * TICKS_PER_HOUR;
}

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export function seasonOf(month: number): Season {
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}
export const SEASON_NAMES: Record<Season, string> = {
  spring: 'wiosna',
  summer: 'lato',
  autumn: 'jesień',
  winter: 'zima',
};

export function formatDate(tick: Tick): string {
  const d = tickToDate(tick);
  return `${d.day} ${MONTH_NAMES_GEN[d.month - 1]} · rok ${d.year}`;
}
export function formatClock(tick: Tick): string {
  const d = tickToDate(tick);
  return `${String(d.hour).padStart(2, '0')}:${String(d.minute).padStart(2, '0')}`;
}
export function hoursToTicks(h: number): number {
  return Math.max(1, Math.ceil(h * TICKS_PER_HOUR));
}

/** Czy dzień roku mieści się w oknie [od, do] (okno może przechodzić przez Nowy Rok). */
export function inWindow(dayOfYear: number, from: [number, number], to: [number, number]): boolean {
  const a = dayOfYearOf(from[0], from[1]);
  const b = dayOfYearOf(to[0], to[1]);
  return a <= b ? dayOfYear >= a && dayOfYear <= b : dayOfYear >= a || dayOfYear <= b;
}
/** Ile dni po końcu okna (0, gdy w oknie lub przed nim). */
export function daysLate(dayOfYear: number, from: [number, number], to: [number, number]): number {
  if (inWindow(dayOfYear, from, to)) return 0;
  const b = dayOfYearOf(to[0], to[1]);
  const d = (dayOfYear - b + DAYS_PER_YEAR) % DAYS_PER_YEAR;
  return d < 180 ? d : 0;
}
