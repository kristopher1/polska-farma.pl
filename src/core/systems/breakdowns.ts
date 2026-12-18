import { perk } from './skills';
import type { Ctx } from '../ctx';
import { addCash, fmtMoney, log } from '../ctx';
import { rngNext, rngRange } from '../rng';
import type { Job, MachineInstance } from '../state';
import { hoursToTicks } from '../time';

/**
 * Awarie maszyn. Intensywność (awarie na motogodzinę) rośnie z wiekiem konstrukcji,
 * spadkiem stanu technicznego (kwadratowo) i przebiegiem. Awaria jest losowana przy wysyłce
 * (RNG gry – deterministycznie), a ujawnia się w trakcie pracy: przestój i koszt naprawy.
 */
export function breakdownRate(ctx: Ctx, m: MachineInstance): number {
  const b = ctx.content.balance.breakdown;
  const def = ctx.content.machine(m.defId);
  const wear = (100 - m.condition) / b.conditionScale;
  return (
    b.perHour[def.ageClass] * (1 + wear * wear) * (1 + m.hours / b.hoursScale) * (1 + perk(ctx, 'breakdown'))
  );
}

/** Prawdopodobieństwo awarii (0–1) któregokolwiek z zestawu w ciągu `hours` godzin pracy. */
export function breakdownRisk(
  ctx: Ctx,
  machines: (MachineInstance | null)[],
  hours: number,
  care = 1,
): number {
  const rate = care * machines.reduce((a, m) => a + (m ? breakdownRate(ctx, m) : 0), 0);
  return 1 - Math.exp(-rate * Math.max(0, hours));
}

/** Losuje awarię dla świeżo utworzonego zadania polowego i wydłuża jego pracę o przestój. */
export function rollBreakdown(ctx: Ctx, job: Job, machines: (MachineInstance | null)[], care = 1): void {
  if (job.data.kind !== 'field') return;
  const b = ctx.content.balance.breakdown;
  const rng = ctx.state.rng;
  const work = job.phases.find((p) => p.type === 'work')!;
  const hours = ((work.end - work.start) * 10) / 60;
  const list = machines.filter((m): m is MachineInstance => !!m);
  if (!list.length || rngNext(rng) >= breakdownRisk(ctx, list, hours, care)) return;
  // która maszyna – proporcjonalnie do jej intensywności awarii
  const rates = list.map((m) => breakdownRate(ctx, m));
  let r = rngNext(rng) * rates.reduce((a, x) => a + x, 0);
  let idx = 0;
  while (idx < list.length - 1 && r >= rates[idx]!) r -= rates[idx++]!;
  const m = list[idx]!;
  const def = ctx.content.machine(m.defId);
  const at = work.start + Math.floor(rngNext(rng) * Math.max(1, work.end - work.start));
  const delay = Math.max(1, hoursToTicks(rngRange(rng, b.delayH[0], b.delayH[1])));
  const hp = def.powerHp ?? def.requiredHp ?? 20;
  const cost = Math.round((hp * rngRange(rng, b.costPerHp[0], b.costPerHp[1])) / 10) * 10;
  const conditionLoss = Math.round(rngRange(rng, b.conditionLoss[0], b.conditionLoss[1]));
  // przestój wydłuża pracę i przesuwa powrót
  work.end += delay;
  for (const ph of job.phases)
    if (ph.type === 'return') {
      ph.start += delay;
      ph.end += delay;
    }
  job.end += delay;
  job.data.breakdown = { machineId: m.id, at, delay, cost, conditionLoss, applied: false };
}

/** Ujawnienie awarii (wywoływane, gdy czas gry dojdzie do chwili awarii). */
export function applyBreakdown(ctx: Ctx, job: Job): void {
  if (job.data.kind !== 'field') return;
  const bd = job.data.breakdown;
  if (!bd || bd.applied) return;
  bd.applied = true;
  const m = ctx.state.machines[bd.machineId];
  const name = m ? ctx.content.machineName(m.defId) : 'maszyna';
  if (m) m.condition = Math.max(0, Math.round((m.condition - bd.conditionLoss) * 10) / 10);
  addCash(ctx, -bd.cost, 'repair', `Awaria w polu: ${name}`);
  const h = (bd.delay * 10) / 60;
  log(
    ctx,
    `Awaria! ${name} stanął na działce ${ctx.world.parcel(job.data.parcelId).nr}. ` +
      `Mechanik: ok. ${h.toLocaleString('pl-PL', { maximumFractionDigits: 1 })} h przestoju, naprawa ${fmtMoney(bd.cost)}.`,
    'bad',
  );
  ctx.events.push({ type: 'MachineBrokeDown', machineId: bd.machineId, jobId: job.id, cost: bd.cost });
}

/** Czy zestaw stoi teraz z powodu awarii (do animacji i listy zadań). */
export function isBrokenDown(job: Job, tick: number): boolean {
  const bd = job.data.kind === 'field' ? job.data.breakdown : undefined;
  return !!bd && tick >= bd.at && tick < bd.at + bd.delay;
}
