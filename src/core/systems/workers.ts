import type { Ctx, Result } from '../ctx';
import { addCash, fail, fmtMoney, log, newId, ok } from '../ctx';
import { rngNext, rngRange } from '../rng';
import type { Worker, WorkersState } from '../state';
import { formatDate, TICKS_PER_DAY } from '../time';

/**
 * Pracownicy. Każda praca polowa potrzebuje kierowcy na cały czas zadania (dojazd, praca, powrót):
 * gospodarz (gracz) i zatrudnieni kierowcy. Oborowi obsługują zwierzęta. Rynek pracy odświeża się
 * co tydzień (RNG gry), pensje stałe płatne 1. dnia miesiąca, sezonowe z góry.
 */

export const OWNER_ID = 'owner';

export const FIRST_M = [
  'Jan',
  'Piotr',
  'Stanisław',
  'Marek',
  'Tomasz',
  'Andrzej',
  'Paweł',
  'Józef',
  'Zbigniew',
  'Kazimierz',
  'Mirosław',
  'Grzegorz',
  'Henryk',
  'Wiesław',
];
const FIRST_F = [
  'Anna',
  'Maria',
  'Teresa',
  'Barbara',
  'Katarzyna',
  'Halina',
  'Agnieszka',
  'Danuta',
  'Elżbieta',
  'Jadwiga',
];
export const LAST = [
  'Nowak',
  'Kowalczyk',
  'Mazur',
  'Krawczyk',
  'Pawlak',
  'Sikora',
  'Baran',
  'Duda',
  'Szewczyk',
  'Zając',
  'Król',
  'Wieczorek',
  'Michalak',
  'Walczak',
  'Kubiak',
  'Wróbel',
  'Dudek',
  'Stępień',
  'Bąk',
  'Kozieł',
];

export function workersState(ctx: Ctx): WorkersState {
  return (ctx.state.workers ??= { staff: [], candidates: [], nextRefreshDay: 0 });
}

export interface Driver {
  id: string;
  name: string;
  skill: number;
  care: number;
  untilTick: number | null;
}

export const OWNER_DRIVER: Driver = {
  id: OWNER_ID,
  name: 'Ty (gospodarz)',
  skill: 1,
  care: 1,
  untilTick: null,
};

/** Kierowcy dostępni do planowania: gospodarz i zatrudnieni kierowcy z ważną umową. */
export function drivers(ctx: Ctx): Driver[] {
  const now = ctx.state.clock.tick;
  const staff = workersState(ctx)
    .staff.filter((w) => w.role === 'driver' && (w.untilTick === null || w.untilTick > now))
    .map((w) => ({ id: w.id, name: w.name, skill: w.skill, care: w.care, untilTick: w.untilTick }));
  return [OWNER_DRIVER, ...staff];
}

export function driverById(ctx: Ctx, id: string | undefined): Driver | null {
  if (!id || id === OWNER_ID) return OWNER_DRIVER;
  const w = workersState(ctx).staff.find((x) => x.id === id);
  return w ? { id: w.id, name: w.name, skill: w.skill, care: w.care, untilTick: w.untilTick } : null;
}

/** Do kiedy kierowca jest zajęty zaplanowanymi pracami (stare zadania bez kierowcy = gospodarz). */
export function busyUntil(ctx: Ctx, id: string): number {
  let t = ctx.state.clock.tick;
  for (const j of ctx.state.jobs)
    if (j.data.kind === 'field' && (j.data.workerId ?? OWNER_ID) === id) t = Math.max(t, j.end);
  return t;
}

/**
 * Wybór kierowcy dla pracy, która może zacząć się najwcześniej o `earliest` (wg maszyn):
 * wskazany albo ten, który najwcześniej się zwolni (przy remisie – najszybszy).
 */
export function pickDriver(
  ctx: Ctx,
  earliest: number,
  wanted?: string | null,
): { driver: Driver; startAt: number } | { error: string } {
  const list = drivers(ctx);
  const pool = wanted ? list.filter((d) => d.id === wanted) : list;
  if (!pool.length) return { error: 'Ten pracownik nie może teraz prowadzić zestawu.' };
  let best: { driver: Driver; startAt: number } | null = null;
  for (const d of pool) {
    const startAt = Math.max(earliest, busyUntil(ctx, d.id));
    if (d.untilTick !== null && startAt >= d.untilTick) continue; // umowa kończy się przed startem
    if (!best || startAt < best.startAt || (startAt === best.startAt && d.skill > best.driver.skill))
      best = { driver: d, startAt };
  }
  return best ?? { error: 'Umowa tego pracownika kończy się przed planowanym startem pracy.' };
}

/** Godziny obsługi zwierząt dziennie: gospodarz + oborowi. */
export function animalCareHours(ctx: Ctx): number {
  const b = ctx.content.balance.workers;
  const now = ctx.state.clock.tick;
  return workersState(ctx)
    .staff.filter((w) => w.role === 'animals' && (w.untilTick === null || w.untilTick > now))
    .reduce((a, w) => a + b.workerAnimalHours * w.skill, b.ownerAnimalHours);
}

function makeCandidate(ctx: Ctx): Worker {
  const b = ctx.content.balance.workers;
  const rng = ctx.state.rng;
  const female = rngNext(rng) < 0.3;
  const first = female ? FIRST_F : FIRST_M;
  const name = `${first[Math.floor(rngNext(rng) * first.length)]} ${LAST[Math.floor(rngNext(rng) * LAST.length)]}`;
  const role = rngNext(rng) < 0.65 ? 'driver' : 'animals';
  const skill = Math.round(rngRange(rng, b.skill[0], b.skill[1]) * 100) / 100;
  const care = Math.round(rngRange(rng, b.care[0], b.care[1]) * 100) / 100;
  const seasonal = rngNext(rng) < 0.45;
  const q = (skill - b.skill[0]) / (b.skill[1] - b.skill[0]); // 0–1
  const noise = rngRange(rng, 0.92, 1.08);
  const range = seasonal ? b.seasonalDailyWage : b.permanentWage;
  const wage =
    Math.round(((range[0] + (range[1] - range[0]) * q) * noise) / (seasonal ? 5 : 50)) * (seasonal ? 5 : 50);
  const days = seasonal ? Math.round(rngRange(rng, b.seasonalDays[0], b.seasonalDays[1])) : 0;
  return {
    id: newId(ctx, 'w'),
    name,
    role,
    skill,
    care,
    contract: seasonal ? 'seasonal' : 'permanent',
    wage,
    days,
    hiredTick: null,
    untilTick: null,
  };
}

/** Koszt zatrudnienia płatny od razu: sezonowa – cały kontrakt, stała – reszta bieżącego miesiąca. */
export function hireCost(ctx: Ctx, w: Worker, dayOfMonth: number): number {
  if (w.contract === 'seasonal') return w.wage * w.days;
  return Math.round((w.wage * Math.max(1, 31 - dayOfMonth)) / 30);
}

export function hireWorker(ctx: Ctx, id: string, dayOfMonth: number): Result {
  const ws = workersState(ctx);
  const w = ws.candidates.find((x) => x.id === id);
  if (!w) return fail('Ten kandydat znalazł już inną pracę.');
  const cost = hireCost(ctx, w, dayOfMonth);
  if (ctx.state.cash < cost) return fail(`Za mało pieniędzy: ${fmtMoney(cost)}.`);
  const now = ctx.state.clock.tick;
  ws.candidates = ws.candidates.filter((x) => x !== w);
  w.hiredTick = now;
  w.untilTick = w.contract === 'seasonal' ? now + w.days * TICKS_PER_DAY : null;
  ws.staff.push(w);
  addCash(
    ctx,
    -cost,
    'wages',
    w.contract === 'seasonal'
      ? `Umowa sezonowa: ${w.name} (${w.days} dni)`
      : `Pensja: ${w.name} (do końca miesiąca)`,
  );
  log(
    ctx,
    `Zatrudniono: ${w.name} – ${w.role === 'driver' ? 'kierowca' : 'oborowy'}` +
      (w.untilTick ? `, do ${formatDate(w.untilTick)}.` : `, umowa stała (${fmtMoney(w.wage)}/mies.).`),
    'good',
  );
  return ok();
}

export function fireCost(ctx: Ctx, w: Worker): number {
  return w.contract === 'permanent' ? Math.round(w.wage * ctx.content.balance.workers.severanceMonths) : 0;
}

export function fireWorker(ctx: Ctx, id: string): Result {
  const ws = workersState(ctx);
  const w = ws.staff.find((x) => x.id === id);
  if (!w) return fail('Nie ma takiego pracownika.');
  if (busyUntil(ctx, w.id) > ctx.state.clock.tick)
    return fail(`${w.name} ma zaplanowane prace – anuluj je albo poczekaj na koniec.`);
  const cost = fireCost(ctx, w);
  if (ctx.state.cash < cost) return fail(`Odprawa kosztuje ${fmtMoney(cost)}.`);
  ws.staff = ws.staff.filter((x) => x !== w);
  if (cost > 0) addCash(ctx, -cost, 'wages', `Odprawa: ${w.name}`);
  log(ctx, `Zwolniono: ${w.name}${cost ? ` (odprawa ${fmtMoney(cost)})` : ''}.`);
  return ok();
}

/** Raz na dobę: rynek pracy, wygasanie umów sezonowych, pensje 1. dnia miesiąca. */
export function workersDaily(ctx: Ctx, day: number, dayOfMonth: number): void {
  const ws = workersState(ctx);
  const b = ctx.content.balance.workers;
  const now = ctx.state.clock.tick;
  if (day >= ws.nextRefreshDay) {
    ws.candidates = [];
    for (let i = 0; i < b.candidates; i++) ws.candidates.push(makeCandidate(ctx));
    ws.nextRefreshDay = day + b.refreshDays;
  }
  for (const w of [...ws.staff]) {
    if (w.untilTick === null || w.untilTick > now) continue;
    if (busyUntil(ctx, w.id) > now) continue; // kończy rozpoczętą pracę
    ws.staff = ws.staff.filter((x) => x !== w);
    log(ctx, `Koniec umowy sezonowej: ${w.name}.`);
  }
  if (dayOfMonth === 1) {
    const sum = ws.staff.filter((w) => w.contract === 'permanent').reduce((a, w) => a + w.wage, 0);
    if (sum > 0)
      addCash(
        ctx,
        -sum,
        'wages',
        `Pensje (${ws.staff.filter((w) => w.contract === 'permanent').length} os.)`,
      );
  }
}
