import { addXp, perk } from './skills';
import type { Operation, MachineDef } from '../content/schema';
import type { Ctx } from '../ctx';
import { addCash, addInventory, fmtAmount, fmtMoney, log } from '../ctx';
import type { FieldJobData, Job, JobPhase, MachineInstance } from '../state';
import { hoursToTicks, tickToDate } from '../time';
import { sowTimingFactor, yieldPerHa } from './crops';
import { applyLime, changePh, recordHarvest, rotationFactor } from './agronomy';
import { fieldGeom } from './consolidation';
import { sellPrice, stationFuelPrice } from './market';
import { applyBreakdown } from './breakdowns';
import { driverById, OWNER_ID } from './workers';
import { completeConstruction, storeProduce } from './buildings';
import { applyMeadowEffect, isMeadowOp, meadowWorkOverride } from './meadow';

export const OP_NAMES: Record<Operation, string> = {
  plough: 'Orka',
  cultivate: 'Uprawa (brona / kultywator)',
  sow: 'Siew',
  fertilize: 'Nawożenie',
  spray: 'Oprysk',
  harvest: 'Zbiór',
  transport: 'Transport',
  mow: 'Koszenie',
  ted: 'Przetrząsanie',
  rake: 'Zgrabianie',
  bale: 'Prasowanie',
  wrap: 'Owijanie bel',
  collect: 'Zbiór bel',
  manure: 'Rozrzucanie obornika',
  lime: 'Wapnowanie',
};

export interface FieldPlan {
  travelH: number;
  workH: number;
  refillH: number;
  passes: number;
  distanceM: number;
  inputs: { commodity: string; amount: number }[];
  fuelL: number;
  /** Paliwo ze zbiornika gospodarstwa (l) i dokupione na stacji (l). */
  fuelFromTankL: number;
  fuelFromStationL: number;
  /** Koszt paliwa ze stacji (zł) – płacony przy wysyłce. */
  fuelCost: number;
  roadSpeedKmh: number;
}

/** Pojazd, który jedzie po drodze (ciągnik albo maszyna samojezdna) i maszyna, która pracuje. */
export function rigDefs(ctx: Ctx, tractor: MachineInstance | null, implement: MachineInstance | null) {
  const tDef = tractor ? ctx.content.machine(tractor.defId) : null;
  const iDef = implement ? ctx.content.machine(implement.defId) : null;
  const mover = tDef ?? iDef;
  const worker = iDef ?? tDef;
  return { tDef, iDef, mover, worker };
}

/** Materiał potrzebny do zabiegu (nasiona, nawóz, środek ochrony). */
export function inputsFor(ctx: Ctx, op: Operation, parcelId: string, cropId: string | null) {
  const area = fieldGeom(ctx, parcelId).areaHa;
  if (op === 'manure')
    return [{ commodity: 'manure', amount: Math.ceil(ctx.content.balance.manure.tPerHa * area * 10) / 10 }];
  if (op === 'lime')
    return [
      { commodity: 'lime', amount: Math.ceil(ctx.content.balance.agronomy.limeTPerHa * area * 10) / 10 },
    ];
  const st = ctx.state.parcels[parcelId]!;
  const cid = op === 'sow' ? cropId : (st.crop?.cropId ?? null);
  if (!cid) return [];
  const crop = ctx.content.crop(cid);
  const r = (x: number) => Math.ceil(x * 10) / 10;
  if (op === 'sow')
    return [{ commodity: crop.seed, amount: r(crop.seedKgPerHa * area * (1 + perk(ctx, 'seed'))) }];
  if (op === 'fertilize') return [{ commodity: 'fertilizer', amount: r(crop.fertKgPerHa * area) }];
  if (op === 'spray')
    return crop.sprayLPerHa > 0 ? [{ commodity: 'spray', amount: r(crop.sprayLPerHa * area) }] : [];
  return [];
}

/**
 * Czas pracy na działce. Kluczowe dla polskich pasów: liczba przejazdów = szerokość działki /
 * szerokość robocza, a każdy przejazd kończy się nawrotem. Na wąskim pasie nawroty i dojazdy
 * zajmują dużą część czasu – większe (scalone) pole pracuje się efektywniej.
 */
export function planFieldWork(
  ctx: Ctx,
  parcelId: string,
  op: Operation,
  worker: MachineDef,
  mover: MachineDef,
  tractorHp: number,
  cropId: string | null,
  /** Szybkość kierowcy (1 = przeciętnie): skraca pracę w polu, nie dojazd. */
  driverSkill = 1,
): FieldPlan {
  const b = ctx.content.balance;
  const wp = ctx.world.parcel(parcelId);
  const geom = fieldGeom(ctx, parcelId);
  driverSkill *= 1 + perk(ctx, 'workSpeed');
  const width = worker.workWidthM ?? 2;
  const passes = Math.max(1, Math.ceil(geom.widthM / width));
  const reserve = worker.requiredHp ? Math.max(0, tractorHp / worker.requiredHp - 1) : 0;
  const speed = (worker.workSpeedKmh ?? 6) * (1 + Math.min(b.work.hpReserveBonusMax, reserve * 0.3));
  const driveH = (passes * geom.lengthM) / 1000 / speed / b.work.efficiency;
  const turnH = (passes * b.work.turnMinutes[worker.ageClass]) / 60;
  let workH = driveH + turnH;
  const roadSpeedKmh = mover.roadSpeedKmh ?? 20;
  // dojazd po grafie dróg: asfalt pełną prędkością, gruntówka i miedza wolniej
  const r = wp.route;
  const distanceM = r ? r.pavedM + r.dirtM + r.offroadM : wp.distanceToFarmM * b.work.roadFactor;
  const travelH = r
    ? (r.pavedM / roadSpeedKmh +
        r.dirtM / (roadSpeedKmh * b.work.dirtSpeedFactor) +
        r.offroadM / (roadSpeedKmh * b.work.offroadSpeedFactor)) /
      1000
    : distanceM / 1000 / roadSpeedKmh;
  let inputs = inputsFor(ctx, op, parcelId, cropId);
  const meadow = meadowWorkOverride(ctx, parcelId, op, travelH);
  // uzupełnianie zbiornika: każdy dodatkowy kurs to dojazd tam i z powrotem + 15 min załadunku
  let refillH = 0;
  const cap = worker.capacity;
  const tonnes = op === 'manure' || op === 'lime';
  if (cap && inputs[0] && (cap.unit === 'kg' || cap.unit === 'l' || (tonnes && cap.unit === 't'))) {
    // wapno (t) w rozsiewaczu nawozu (kg)
    const amt = op === 'lime' && cap.unit === 'kg' ? inputs[0].amount * 1000 : inputs[0].amount;
    const trips = Math.ceil(amt / cap.amount);
    refillH = Math.max(0, trips - 1) * (2 * travelH + 0.25);
  }
  if (op === 'harvest' && cap && cap.unit === 't') {
    const crop = ctx.state.parcels[parcelId]?.crop;
    if (crop) {
      const est = ctx.content.crop(crop.cropId).baseYieldTph * geom.areaHa;
      refillH = Math.ceil(est / cap.amount) * (10 / 60); // rozładunek zbiornika na przyczepę
    }
  }
  if (meadow) {
    workH = meadow.workH;
    refillH = meadow.refillH;
    inputs = meadow.inputs;
  }
  workH /= driverSkill;
  refillH /= driverSkill;
  const totalH = 2 * travelH + workH + refillH;
  const fuelL = Math.round((mover.fuelLph ?? 5) * totalH * (1 + perk(ctx, 'fuel')) * 10) / 10;
  const tank = ctx.state.inventory.diesel ?? 0;
  const fuelFromTankL = Math.round(Math.min(tank, fuelL) * 10) / 10;
  const fuelFromStationL = Math.round((fuelL - fuelFromTankL) * 10) / 10;
  return {
    travelH,
    workH,
    refillH,
    passes,
    distanceM,
    inputs,
    fuelL,
    fuelFromTankL,
    fuelFromStationL,
    fuelCost: Math.round(fuelFromStationL * stationFuelPrice(ctx) * 100) / 100,
    roadSpeedKmh,
  };
}

export function buildFieldJob(
  ctx: Ctx,
  id: string,
  data: FieldJobData,
  plan: FieldPlan,
  startAt = ctx.state.clock.tick,
): Job {
  const created = ctx.state.clock.tick;
  const now = Math.max(created, startAt);
  const tTravel = hoursToTicks(plan.travelH);
  const tWork = hoursToTicks(plan.workH + plan.refillH);
  const phases: JobPhase[] = [
    { type: 'travel', start: now, end: now + tTravel },
    { type: 'work', start: now + tTravel, end: now + tTravel + tWork },
    { type: 'return', start: now + tTravel + tWork, end: now + 2 * tTravel + tWork },
  ];
  return { id, createdTick: created, start: now, end: phases[2]!.end, phases, data };
}

/** Skutek zabiegu na działce – wywoływany w chwili zakończenia fazy pracy. */
function applyFieldEffect(ctx: Ctx, job: Job, d: FieldJobData): void {
  const st = ctx.state.parcels[d.parcelId]!;
  const wp = ctx.world.parcel(d.parcelId);
  const now = ctx.state.clock.tick;
  st.lastOps.unshift({ op: d.op, tick: now });
  st.activeYear = tickToDate(now).year;
  if (d.op === 'manure') st.ecoYear = st.activeYear;
  st.lastOps.length = Math.min(st.lastOps.length, 8);
  if (isMeadowOp(d.op)) applyMeadowEffect(ctx, d);
  else
    switch (d.op) {
      case 'plough':
        st.surface = 'ploughed';
        st.crop = null;
        break;
      case 'manure':
        st.manured = true;
        break;
      case 'cultivate':
        st.surface = 'cultivated';
        break;
      case 'sow': {
        const cropId = d.cropId!;
        const prepared = st.surface === 'cultivated' ? 1 : ctx.content.balance.yield.noCultivation;
        st.crop = {
          cropId,
          sownTick: now,
          gdd: 0,
          stage: 0,
          sowFactor: prepared * sowTimingFactor(ctx, cropId, now),
          rotation: rotationFactor(ctx, d.parcelId, ctx.content.crop(cropId)).f,
          // uprawa po oborniku liczy się jako nawieziona
          fertilized: !!st.manured,
          sprayed: false,
          rainDays: 0,
          growDays: 0,
        };
        st.manured = false;
        st.surface = 'sown';
        ctx.events.push({ type: 'CropSown', parcelId: d.parcelId, cropId });
        break;
      }
      case 'fertilize':
        if (st.crop) st.crop.fertilized = true;
        changePh(ctx, d.parcelId, -ctx.content.balance.agronomy.fertilizeAcid);
        break;
      case 'lime':
        applyLime(ctx, d.parcelId);
        break;
      case 'spray':
        if (st.crop) st.crop.sprayed = true;
        break;
      case 'harvest': {
        const c = st.crop;
        if (!c) break;
        const def = ctx.content.crop(c.cropId);
        const amount = Math.round(yieldPerHa(ctx, d.parcelId, c) * wp.areaHa * 100) / 100;
        const price = sellPrice(ctx, def.commodity);
        const sold = d.destination === 'sell';
        const value = Math.round(amount * price);
        let overflow = 0;
        if (sold) addCash(ctx, value, 'sale', `Sprzedaż z pola: ${def.name} ${fmtAmount(amount, 't')}`);
        else overflow = storeProduce(ctx, def.commodity, amount).sold;
        recordHarvest(ctx, d.parcelId, c.cropId);
        st.crop = null;
        st.surface = 'stubble';
        ctx.events.push({
          type: 'CropHarvested',
          parcelId: d.parcelId,
          commodity: def.commodity,
          amount,
          sold,
          value,
        });
        log(
          ctx,
          `Zebrano ${def.name.toLowerCase()} z działki ${wp.nr}: ${fmtAmount(amount, 't')} ` +
            `(${(amount / wp.areaHa).toFixed(2)} t/ha)` +
            (sold
              ? `, sprzedano za ${fmtMoney(value)}.`
              : overflow > 0
                ? `, do magazynu ${fmtAmount(amount - overflow, 't')} (reszta do skupu).`
                : ', do magazynu.'),
          'good',
        );
        break;
      }
      default:
        break;
    }
  ctx.events.push({ type: 'FieldOperationCompleted', parcelId: d.parcelId, op: d.op });
  ctx.events.push({ type: 'JobPhaseChanged', jobId: job.id, phase: 'return' });
}

function wearMachines(ctx: Ctx, job: Job, d: FieldJobData, hours: number): void {
  for (const id of [d.tractorId, d.implementId]) {
    if (!id) continue;
    const m = ctx.state.machines[id];
    if (!m) continue;
    m.hours = Math.round((m.hours + hours) * 10) / 10;
    m.condition = Math.max(
      0,
      Math.round((m.condition - hours * ctx.content.balance.wear.conditionPerWorkHour) * 10) / 10,
    );
    // w kolejce maszyna jest zarezerwowana przez ostatnie zadanie – zwalniamy tylko własną rezerwację
    if (m.busyJobId === job.id) m.busyJobId = null;
  }
}

function completeJob(ctx: Ctx, job: Job): void {
  const d = job.data;
  if (d.kind === 'field') {
    for (const pid of d.members ?? [d.parcelId]) {
      const st = ctx.state.parcels[pid];
      if (st && st.busyJobId === job.id) st.busyJobId = null;
    }
    const hours = ((job.end - job.start) * 10) / 60;
    wearMachines(ctx, job, d, hours);
    const area = (d.members ?? [d.parcelId]).reduce((a, id) => a + ctx.world.parcel(id).areaHa, 0);
    addXp(ctx, area * ctx.content.balance.skills.xpPerHa + ctx.content.balance.skills.xpPerJob);
    log(ctx, `Zestaw wrócił z działki ${ctx.world.parcel(d.parcelId).nr} (${OP_NAMES[d.op].toLowerCase()}).`);
  } else if (d.kind === 'construction') {
    completeConstruction(ctx, job);
  } else {
    for (const it of d.items) addInventory(ctx, it.commodity, it.amount);
    if (d.machineDefId) {
      const id = `m${ctx.state.nextId++}`;
      ctx.state.machines[id] = {
        id,
        defId: d.machineDefId,
        condition: d.machineState?.condition ?? 100,
        hours: d.machineState?.hours ?? 0,
        busyJobId: null,
        boughtTick: ctx.state.clock.tick,
      };
    }
    ctx.events.push({ type: 'DeliveryArrived', jobId: job.id, label: d.label });
    log(ctx, `Dostawa: ${d.label}.`, 'good');
  }
  ctx.events.push({ type: 'JobCompleted', jobId: job.id });
}

/** Wywoływane co tick: przejścia faz, skutki zabiegów, zakończenia zadań. */
export function processJobs(ctx: Ctx): void {
  const now = ctx.state.clock.tick;
  const done: Job[] = [];
  for (const job of ctx.state.jobs) {
    if (job.data.kind === 'field') {
      const work = job.phases.find((p) => p.type === 'work')!;
      const bd = job.data.breakdown;
      if (bd && !bd.applied && now >= bd.at) applyBreakdown(ctx, job);
      if (!job.effectApplied && now >= work.end) {
        job.effectApplied = true;
        for (const m of job.data.members ?? [job.data.parcelId])
          applyFieldEffect(ctx, job, { ...job.data, parcelId: m });
      }
      const travel = job.phases[0]!;
      if (travel.end === now && travel.end !== work.end) {
        ctx.events.push({ type: 'JobPhaseChanged', jobId: job.id, phase: 'work' });
      }
    }
    if (job.end <= now) done.push(job);
  }
  if (done.length) {
    ctx.state.jobs = ctx.state.jobs.filter((j) => !done.includes(j));
    for (const j of done) completeJob(ctx, j);
  }
}

/**
 * Płatne przyspieszenie: wszystkie pozostałe fazy kończą się teraz.
 * Koszt proporcjonalny do pozostałych godzin gry.
 */
export function speedUpCost(ctx: Ctx, job: Job): number {
  const leftH = Math.max(0, ((job.end - ctx.state.clock.tick) * 10) / 60);
  return Math.max(10, Math.ceil(leftH * ctx.content.balance.delivery.speedUpZlPerGameHour));
}

export function finishJobNow(ctx: Ctx, job: Job): void {
  const now = ctx.state.clock.tick;
  for (const ph of job.phases) {
    ph.start = Math.min(ph.start, now);
    ph.end = Math.min(ph.end, now);
  }
  job.end = now;
  // awaria zaplanowana na później i tak się wydarzy (przyspieszenie nie naprawia maszyny)
  if (job.data.kind === 'field' && job.data.breakdown && !job.data.breakdown.applied)
    job.data.breakdown.at = Math.min(job.data.breakdown.at, now);
  // skutek pracy zostanie zastosowany w processJobs (work.end === now)
  processJobs(ctx);
}

export function jobLabel(ctx: Ctx, job: Job): string {
  const d = job.data;
  if (d.kind === 'delivery') return `Dostawa: ${d.label}`;
  if (d.kind === 'construction') return `Budowa: ${d.label}`;
  const machine = d.tractorId ?? d.implementId;
  const name = machine ? ctx.content.machineName(ctx.state.machines[machine]!.defId) : '';
  const drv = d.workerId && d.workerId !== OWNER_ID ? driverById(ctx, d.workerId)?.name : null;
  return `${OP_NAMES[d.op]} · działka ${ctx.world.parcel(d.parcelId).nr} · ${name}${drv ? ` · ${drv}` : ''}`;
}
