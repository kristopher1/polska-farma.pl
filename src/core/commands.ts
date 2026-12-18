import { learnPerk } from './systems/skills';
import { setProcessor } from './systems/processing';
import { isMeadowOp, meadowBlocker, meadowMachineBlocker } from './systems/meadow';
import { leaseEndTick } from './systems/economy';
import { sellPrice } from './systems/market';
import type { Operation } from './content/schema';
import {
  type Ctx,
  type Result,
  addCash,
  addInventory,
  fail,
  fmtAmount,
  fmtMoney,
  log,
  newId,
  ok,
} from './ctx';
import {
  buildFieldJob,
  finishJobNow,
  OP_NAMES,
  planFieldWork,
  rigDefs,
  speedUpCost,
  type FieldPlan,
} from './systems/jobs';
import type { MachineInstance } from './state';
import { buyPrice } from './systems/market';
import { landValue, takeOverFromNpc } from './systems/land';
import { breakdownRisk, rollBreakdown } from './systems/breakdowns';
import { dealerOffer } from './systems/usedMarket';
import { capacity, demolishBuilding, placeBuilding } from './systems/buildings';
import { buyAnimals, callVet, sellAnimals, setFeedBlocked } from './systems/animals';
import { fireWorker, hireWorker, pickDriver, type Driver } from './systems/workers';
import { applySubsidy, repayLoan, takeLoan } from './systems/bank';
import { soilTest } from './systems/agronomy';
import { bidTender, withdrawBid } from './systems/village';
import { consolidate, fieldMembers, splitGroup } from './systems/consolidation';
import { formatClock, formatDate, hoursToTicks, type Speed, SPEEDS, TICKS_PER_DAY, tickToDate } from './time';

/** Komendy gracza. Każda jest walidowana w rdzeniu; UI tylko je wysyła. */
export type Command =
  | { type: 'SetSpeed'; speed: Speed }
  | {
      type: 'DispatchFieldWork';
      parcelId: string;
      op: Operation;
      tractorId: string | null;
      implementId: string | null;
      cropId?: string | null;
      destination?: 'store' | 'sell';
      /** Gdy maszyny są zajęte: zaplanuj zadanie po ich bieżącej pracy (kolejka). */
      queue?: boolean;
      /** Kierowca: 'owner', id pracownika albo brak (najwcześniej wolny). */
      workerId?: string | null;
    }
  | { type: 'SpeedUpJob'; jobId: string }
  | { type: 'CancelJob'; jobId: string }
  | { type: 'OrderMaterials'; commodity: string; amount: number }
  | { type: 'BuyMachine'; defId: string }
  | { type: 'SellCommodity'; commodity: string; amount: number }
  | { type: 'BuyParcel'; parcelId: string }
  | { type: 'SellParcel'; parcelId: string }
  | { type: 'LeaseParcel'; parcelId: string }
  | { type: 'SetTutorial'; step: number | null }
  | { type: 'EndLease'; parcelId: string }
  | { type: 'RepairMachine'; machineId: string }
  | { type: 'BuyUsedMachine'; listingId: string }
  | { type: 'SellMachine'; machineId: string }
  | { type: 'PlaceBuilding'; defId: string; c: number; r: number; rot: 0 | 1 }
  | { type: 'DemolishBuilding'; buildingId: string }
  | { type: 'BuyAnimals'; animalId: string; count: number }
  | { type: 'SellAnimals'; animalId: string; count: number; batchId?: string }
  | { type: 'CallVet'; animalId: string }
  | { type: 'SetFeedBlocked'; commodity: string; blocked: boolean }
  | { type: 'HireWorker'; candidateId: string }
  | { type: 'FireWorker'; workerId: string }
  | { type: 'TakeLoan'; kind: 'working' | 'investment'; amount: number; months: number }
  | { type: 'RepayLoan'; loanId: string }
  | { type: 'ApplySubsidy' }
  | { type: 'SoilTest'; parcelIds: string[] }
  | { type: 'BidTender'; tenderId: string; amount: number }
  | { type: 'WithdrawBid'; tenderId: string }
  | { type: 'Consolidate'; parcelIds: string[] }
  | { type: 'SplitField'; groupId: string }
  | { type: 'LearnPerk'; perkId: string }
  | { type: 'SetProcessor'; buildingId: string; paused?: boolean; input?: string | null }
  | { type: 'RenameFarm'; name: string }
  | { type: 'SetTheme'; theme: 'yellow' | 'green' | 'red' | 'blue' }
  | { type: 'SetNameSet'; nameSet: 'real' | 'fictional' };

/** Jaki stan działki dopuszcza dany zabieg. Zwraca komunikat błędu albo null. */
export function fieldOpBlocker(ctx: Ctx, parcelId: string, op: Operation): string | null {
  const st = ctx.state.parcels[parcelId];
  if (!st) return 'Nieznana działka.';
  const wp = ctx.world.parcel(parcelId);
  if (st.owner !== 'player') return 'To nie jest Twoja działka.';
  if (st.busyJobId) return 'Na działce trwa już praca.';
  if (wp.landUse === 'meadow') return meadowBlocker(ctx, st, parcelId, op);
  if (wp.landUse !== 'arable') return 'Na tej działce nie ma gruntu ornego ani łąki.';
  if (isMeadowOp(op)) return 'Koszenie i prasowanie wykonuje się na łąkach.';
  const c = st.crop;
  switch (op) {
    case 'manure':
      if (c) return 'Obornik rozrzuca się przed siewem – na ściernisko albo zaoraną działkę.';
      return st.manured ? 'Obornik jest już rozrzucony – teraz siew.' : null;
    case 'lime':
      if (c) return 'Wapnuje się po zbiorze – na ściernisko albo przed orką.';
      return st.surface === 'sown' ? 'Działka jest obsiana.' : null;
    case 'plough':
      if (c) return 'Na działce rośnie uprawa – najpierw zbiór.';
      if (st.surface === 'ploughed') return 'Działka jest już zaorana.';
      return st.surface === 'cultivated' ? 'Działka jest już przygotowana do siewu.' : null;
    case 'cultivate':
      return c
        ? 'Na działce rośnie uprawa.'
        : st.surface === 'cultivated'
          ? 'Działka jest już uprawiona.'
          : null;
    case 'sow':
      if (c) return 'Działka jest już obsiana.';
      return st.surface === 'ploughed' || st.surface === 'cultivated'
        ? null
        : 'Przed siewem trzeba zaorać działkę.';
    case 'fertilize':
      if (!c || c.stage >= 5) return 'Nawozi się rosnącą uprawę.';
      return c.fertilized ? 'Uprawa jest już nawieziona w tym sezonie.' : null;
    case 'spray':
      if (!c || c.stage >= 5) return 'Oprysk wykonuje się na rosnącej uprawie.';
      return c.sprayed ? 'Uprawa jest już opryskana w tym sezonie.' : null;
    case 'harvest':
      return c && c.stage >= 5 ? null : 'Uprawa nie jest jeszcze dojrzała.';
    default:
      return 'Ten zabieg nie jest jeszcze dostępny.';
  }
}

/** Przekazanie działki od sąsiada: jego uprawa i siano zostają u niego (bez darmowych plonów). */
export type DispatchCmd = Extract<Command, { type: 'DispatchFieldWork' }>;

/**
 * Walidacja i plan wysyłki zestawu – bez zmiany stanu. Używane przez komendę
 * oraz przez UI (podgląd czasu, paliwa i materiałów przed zatwierdzeniem).
 */
export function previewFieldWork(
  ctx: Ctx,
  c: DispatchCmd,
):
  | {
      ok: true;
      plan: FieldPlan;
      tractor: MachineInstance | null;
      implement: MachineInstance;
      cropId: string | null;
      /** Początek pracy: teraz albo po zwolnieniu maszyn (kolejka). */
      startAt: number;
      /** Prawdopodobieństwo awarii zestawu w trakcie tej pracy (0–1). */
      breakdownRisk: number;
      driver: Driver;
    }
  | { ok: false; error: string } {
  const block = fieldOpBlocker(ctx, c.parcelId, c.op);
  if (block) return { ok: false, error: block };
  for (const m of fieldMembers(ctx, c.parcelId)) {
    const mb = m === c.parcelId ? null : fieldOpBlocker(ctx, m, c.op);
    if (mb) return { ok: false, error: `Działka ${ctx.world.parcel(m).nr} pola scalonego: ${mb}` };
  }
  const s = ctx.state;
  const implement = c.implementId ? (s.machines[c.implementId] ?? null) : null;
  if (c.implementId && !implement) return { ok: false, error: 'Nie masz takiej maszyny.' };
  const iDef = implement ? ctx.content.machine(implement.defId) : null;
  if (!implement || !iDef || !iDef.operations.includes(c.op)) {
    return { ok: false, error: `Wybierz maszynę do zabiegu: ${OP_NAMES[c.op].toLowerCase()}.` };
  }
  const machineBlock = meadowMachineBlocker(ctx, c.parcelId, c.op, iDef);
  if (ctx.world.parcel(c.parcelId).landUse === 'meadow' && machineBlock)
    return { ok: false, error: machineBlock };
  const selfPropelled = !!iDef.selfPropelled;
  const tractor = !selfPropelled && c.tractorId ? (s.machines[c.tractorId] ?? null) : null;
  if (!selfPropelled) {
    if (!tractor) return { ok: false, error: 'Wybierz ciągnik.' };
    const tDef = ctx.content.machine(tractor.defId);
    if (tDef.category !== 'tractor') return { ok: false, error: 'To nie jest ciągnik.' };
    if ((iDef.requiredHp ?? 0) > (tDef.powerHp ?? 0)) {
      return {
        ok: false,
        error:
          `Za mało mocy: ${ctx.content.machineName(iDef.id)} wymaga ${iDef.requiredHp} KM, ` +
          `a ${ctx.content.machineName(tDef.id)} ma ${tDef.powerHp} KM.`,
      };
    }
  }
  let startAt = s.clock.tick;
  for (const m of [tractor, implement]) {
    if (!m) continue;
    if (m.busyJobId) {
      if (!c.queue)
        return {
          ok: false,
          error: `${ctx.content.machineName(m.defId)} jest zajęty innym zadaniem (możesz zaplanować pracę w kolejce).`,
        };
      // maszyna zarezerwowana do końca swojego ostatniego zadania
      const last = s.jobs.find((j) => j.id === m.busyJobId);
      if (last) startAt = Math.max(startAt, last.end);
    }
    if (m.condition < 5) return { ok: false, error: `${ctx.content.machineName(m.defId)} wymaga naprawy.` };
  }
  let cropId: string | null = null;
  if (c.op === 'sow') {
    cropId = c.cropId ?? null;
    if (!cropId || cropId === 'grass') return { ok: false, error: 'Wybierz uprawę do siewu.' };
    ctx.content.crop(cropId);
  }
  const pick = pickDriver(ctx, startAt, c.workerId);
  if ('error' in pick) return { ok: false, error: pick.error };
  if (pick.startAt > startAt && !c.queue)
    return { ok: false, error: 'Wszyscy kierowcy są zajęci (możesz zaplanować pracę w kolejce).' };
  startAt = pick.startAt;
  const driver = pick.driver;
  const { tDef, mover, worker } = rigDefs(ctx, tractor, implement);
  const plan = planFieldWork(
    ctx,
    c.parcelId,
    c.op,
    worker!,
    mover!,
    tDef?.powerHp ?? iDef.powerHp ?? 0,
    cropId,
    driver.skill,
  );
  for (const inp of plan.inputs) {
    const have = s.inventory[inp.commodity] ?? 0;
    if (have + 1e-9 < inp.amount) {
      const cd = ctx.content.commodity(inp.commodity);
      return {
        ok: false,
        error: `Brakuje: ${cd.name} – potrzeba ${fmtAmount(inp.amount, cd.unit)}, w magazynie ${fmtAmount(have, cd.unit)}.`,
      };
    }
  }
  // paliwo ze zbiornika jest już opłacone – ujemne saldo nie blokuje wysyłki, gdy stacja niepotrzebna
  if (plan.fuelCost > 0 && s.cash < plan.fuelCost)
    return { ok: false, error: `Brak pieniędzy na paliwo ze stacji (${fmtMoney(plan.fuelCost)}).` };
  const risk = breakdownRisk(ctx, [tractor, implement], plan.workH + plan.refillH, driver.care);
  return { ok: true, plan, tractor, implement, cropId, startAt, breakdownRisk: risk, driver };
}

function dispatchFieldWork(ctx: Ctx, c: DispatchCmd): Result {
  const pv = previewFieldWork(ctx, c);
  if (!pv.ok) return fail(pv.error);
  const { plan, tractor, implement, cropId, startAt, driver } = pv;
  const s = ctx.state;
  for (const inp of plan.inputs) addInventory(ctx, inp.commodity, -inp.amount);
  if (plan.fuelFromTankL > 0) addInventory(ctx, 'diesel', -plan.fuelFromTankL);
  if (plan.fuelFromStationL > 0)
    addCash(ctx, -plan.fuelCost, 'fuel', `Paliwo na stacji: ${plan.fuelFromStationL} l`);
  const id = newId(ctx, 'j');
  const job = buildFieldJob(
    ctx,
    id,
    {
      kind: 'field',
      parcelId: c.parcelId,
      op: c.op,
      tractorId: tractor?.id ?? null,
      implementId: implement.id,
      cropId,
      consumed: plan.inputs,
      passes: plan.passes,
      destination: c.destination ?? 'store',
      fuelTankL: plan.fuelFromTankL,
      workerId: driver.id,
      ...(fieldMembers(ctx, c.parcelId).length > 1 ? { members: fieldMembers(ctx, c.parcelId) } : {}),
    },
    plan,
    startAt,
  );
  rollBreakdown(ctx, job, [tractor, implement], driver.care);
  s.jobs.push(job);
  for (const m of job.data.kind === 'field' ? (job.data.members ?? [c.parcelId]) : [c.parcelId])
    s.parcels[m]!.busyJobId = id;
  if (tractor) tractor.busyJobId = id;
  implement.busyJobId = id;
  ctx.events.push({ type: 'JobStarted', jobId: id });
  const wp = ctx.world.parcel(c.parcelId);
  log(
    ctx,
    `${startAt > s.clock.tick ? `Zaplanowano (start ${formatDate(startAt)} ${formatClock(startAt)})` : 'Wysłano'}: ` +
      `${OP_NAMES[c.op].toLowerCase()} na działce ${wp.nr} (${plan.passes} przejazdów, ` +
      `dojazd ${(plan.distanceM / 1000).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} km` +
      `${driver.id === 'owner' ? '' : `, kieruje ${driver.name}`}).`,
  );
  return ok();
}

function orderDelivery(
  ctx: Ctx,
  label: string,
  items: { commodity: string; amount: number }[],
  machineDefId: string | null,
  cost: number,
  hours: number,
  category: 'purchase-materials' | 'purchase-machine',
  machineState?: { condition: number; hours: number },
): Result {
  if (ctx.state.cash < cost) return fail(`Za mało pieniędzy: potrzeba ${fmtMoney(cost)}.`);
  addCash(ctx, -cost, category, `Zamówienie: ${label}`);
  const now = ctx.state.clock.tick;
  const end = now + hoursToTicks(hours);
  const id = newId(ctx, 'd');
  ctx.state.jobs.push({
    id,
    createdTick: now,
    start: now,
    end,
    phases: [{ type: 'wait', start: now, end }],
    data: { kind: 'delivery', items, machineDefId, label, ...(machineState ? { machineState } : {}) },
  });
  ctx.events.push({ type: 'JobStarted', jobId: id });
  log(ctx, `Zamówiono: ${label} (${fmtMoney(cost)}), dostawa za ${hours} h.`);
  return ok();
}

export function execute(ctx: Ctx, c: Command): Result {
  const s = ctx.state;
  switch (c.type) {
    case 'SetSpeed':
      if (!SPEEDS.includes(c.speed)) return fail('Niedozwolona prędkość.');
      s.clock.speed = c.speed;
      return ok();
    case 'DispatchFieldWork':
      return dispatchFieldWork(ctx, c);
    case 'SpeedUpJob': {
      const job = s.jobs.find((j) => j.id === c.jobId);
      if (!job) return fail('Nie ma takiego zadania.');
      const cost = speedUpCost(ctx, job);
      if (s.cash < cost) return fail(`Przyspieszenie kosztuje ${fmtMoney(cost)}.`);
      addCash(ctx, -cost, 'speedup', 'Przyspieszenie zadania');
      finishJobNow(ctx, job);
      return ok();
    }
    case 'CancelJob': {
      const job = s.jobs.find((j) => j.id === c.jobId);
      if (!job) return fail('Nie ma takiego zadania.');
      if (job.data.kind === 'construction') return demolishBuilding(ctx, job.data.buildingId);
      if (job.data.kind !== 'field') return fail('Zamówienia nie można anulować.');
      if (s.clock.tick >= job.phases[0]!.end)
        return fail('Zestaw jest już na polu – można tylko przyspieszyć.');
      const fd = job.data;
      const machineIds = [fd.tractorId, fd.implementId].filter((x): x is string => !!x);
      const later = s.jobs.some(
        (j) =>
          j !== job &&
          j.data.kind === 'field' &&
          j.start >= job.end &&
          machineIds.some(
            (id) => id === (j.data as typeof fd).tractorId || id === (j.data as typeof fd).implementId,
          ),
      );
      if (later)
        return fail('Po tym zadaniu w kolejce są kolejne dla tych maszyn – anuluj najpierw późniejsze.');
      for (const inp of fd.consumed) addInventory(ctx, inp.commodity, inp.amount);
      if (fd.fuelTankL) addInventory(ctx, 'diesel', fd.fuelTankL);
      for (const m of fd.members ?? [fd.parcelId]) s.parcels[m]!.busyJobId = null;
      s.jobs = s.jobs.filter((j) => j !== job);
      for (const id of machineIds) {
        const m = s.machines[id];
        if (!m || m.busyJobId !== job.id) continue;
        // rezerwacja wraca do poprzedniego zadania tej maszyny (jeśli jest)
        const prev = s.jobs
          .filter((j) => j.data.kind === 'field' && (j.data.tractorId === id || j.data.implementId === id))
          .sort((a, b) => b.end - a.end)[0];
        m.busyJobId = prev?.id ?? null;
      }
      ctx.events.push({ type: 'JobCancelled', jobId: job.id });
      log(ctx, 'Anulowano zadanie – materiały wróciły do magazynu.');
      return ok();
    }
    case 'OrderMaterials': {
      const cd = ctx.content.commodity(c.commodity);
      if (cd.sellable) return fail('Tego towaru nie kupuje się w sklepie.');
      if (!(c.amount > 0)) return fail('Podaj ilość.');
      if (c.commodity === 'diesel') {
        const free = fuelTankFree(ctx);
        if (c.amount > free + 1e-9)
          return fail(
            `Zbiorniki paliwa pomieszczą jeszcze ${fmtAmount(Math.max(0, free), 'l')} (pojemność ${fmtAmount(capacity(ctx, 'fuel'), 'l')}, z zamówieniami w drodze). Postaw większy zbiornik.`,
          );
      }
      const cost = Math.round(c.amount * buyPrice(ctx, c.commodity) * 100) / 100;
      return orderDelivery(
        ctx,
        `${cd.name} ${fmtAmount(c.amount, cd.unit)}`,
        [{ commodity: c.commodity, amount: c.amount }],
        null,
        cost,
        ctx.content.balance.delivery.materialsHours,
        'purchase-materials',
      );
    }
    case 'BuyMachine': {
      const def = ctx.content.machine(c.defId);
      return orderDelivery(
        ctx,
        ctx.content.machineName(def.id),
        [],
        def.id,
        def.price,
        ctx.content.balance.delivery.machineHours,
        'purchase-machine',
      );
    }
    case 'SellCommodity': {
      const cd = ctx.content.commodity(c.commodity);
      const have = s.inventory[c.commodity] ?? 0;
      if (!cd.sellable) return fail('Tego nie skupujemy.');
      const amount = Math.min(have, c.amount);
      if (!(amount > 0)) return fail('Brak towaru w magazynie.');
      const price = sellPrice(ctx, c.commodity);
      const value = Math.round(amount * price);
      addInventory(ctx, c.commodity, -amount);
      addCash(ctx, value, 'sale', `Skup: ${cd.name} ${fmtAmount(amount, cd.unit)}`);
      ctx.events.push({ type: 'CommoditySold', commodity: c.commodity, amount, value });
      log(
        ctx,
        `Sprzedano ${cd.name.toLowerCase()} ${fmtAmount(amount, cd.unit)} za ${fmtMoney(value)}.`,
        'good',
      );
      return ok();
    }
    case 'BuyParcel': {
      const st = s.parcels[c.parcelId];
      if (!st) return fail('Nieznana działka.');
      if (st.owner === 'player') return fail('To już Twoja działka.');
      if (!st.forSale) return fail('Ta działka nie jest na sprzedaż.');
      if (s.cash < st.askPrice) return fail(`Za mało pieniędzy: działka kosztuje ${fmtMoney(st.askPrice)}.`);
      const price = st.askPrice;
      addCash(ctx, -price, 'land-buy', `Zakup działki ${ctx.world.parcel(c.parcelId).nr}`);
      takeOverFromNpc(ctx, c.parcelId);
      st.owner = 'player';
      delete st.npcId;
      st.forSale = false;
      st.askPrice = 0;
      st.leaseOffer = 0;
      ctx.events.push({ type: 'ParcelBought', parcelId: c.parcelId, price });
      log(
        ctx,
        `Kupiono działkę ${ctx.world.parcel(c.parcelId).nr} (${ctx.world.parcel(c.parcelId).areaHa.toFixed(4)} ha) za ${fmtMoney(price)}.`,
        'good',
      );
      return ok();
    }
    case 'SetTutorial':
      s.tutorial = c.step;
      return ok();
    case 'LeaseParcel': {
      const st = s.parcels[c.parcelId];
      if (!st) return fail('Nieznana działka.');
      if (st.owner === 'player') return fail('Już gospodarujesz na tej działce.');
      if (st.leaseOffer <= 0) return fail('Ta działka nie jest do wydzierżawienia.');
      const rent = st.leaseOffer;
      if (s.cash < rent) return fail(`Za mało pieniędzy: czynsz za pierwszy rok to ${fmtMoney(rent)}.`);
      const nr = ctx.world.parcel(c.parcelId).nr;
      addCash(ctx, -rent, 'rent', `Czynsz dzierżawny za działkę ${nr} (pierwszy rok)`);
      takeOverFromNpc(ctx, c.parcelId);
      const now = s.clock.tick;
      st.owner = 'player';
      st.leaseOffer = 0;
      st.forSale = false;
      st.lease = {
        rentPerYear: rent,
        startTick: now,
        untilTick: leaseEndTick(ctx),
        nextPaymentTick: now + 365 * TICKS_PER_DAY,
        warned: false,
      };
      ctx.events.push({ type: 'LeaseStarted', parcelId: c.parcelId, rentPerYear: rent });
      log(
        ctx,
        `Wydzierżawiono działkę ${nr} do ${formatDate(st.lease.untilTick)} za ${fmtMoney(rent)}/rok.`,
        'good',
      );
      return ok();
    }
    case 'EndLease': {
      const st = s.parcels[c.parcelId];
      if (!st?.lease) return fail('Ta działka nie jest dzierżawiona.');
      if (st.busyJobId) return fail('Na działce trwa praca.');
      delete st.lease;
      st.owner = 'npc';
      st.crop = null;
      if (st.meadow) {
        st.meadow.swath = null;
        st.meadow.bales = null;
      }
      ctx.events.push({ type: 'LeaseEnded', parcelId: c.parcelId });
      log(
        ctx,
        `Wypowiedziano dzierżawę działki ${ctx.world.parcel(c.parcelId).nr}. Czynsz nie podlega zwrotowi.`,
      );
      return ok();
    }
    case 'SellParcel': {
      const st = s.parcels[c.parcelId];
      if (!st || st.owner !== 'player') return fail('To nie jest Twoja działka.');
      if (st.lease) return fail('Dzierżawionej działki nie można sprzedać – możesz wypowiedzieć dzierżawę.');
      if (st.groupId) return fail('Działka należy do pola scalonego – najpierw je podziel.');
      if (st.busyJobId) return fail('Na działce trwa praca.');
      if (
        ctx.world.world.startParcels.includes(c.parcelId) &&
        c.parcelId === ctx.world.world.startParcels[0]
      ) {
        return fail('Na tej działce stoi Twoje siedlisko – nie można jej sprzedać.');
      }
      const price = Math.round(landValue(ctx, c.parcelId) * ctx.content.balance.land.sellToNpcFactor);
      addCash(ctx, price, 'land-sell', `Sprzedaż działki ${ctx.world.parcel(c.parcelId).nr}`);
      st.owner = 'npc';
      ctx.events.push({ type: 'ParcelSold', parcelId: c.parcelId, price });
      log(ctx, `Sprzedano działkę ${ctx.world.parcel(c.parcelId).nr} za ${fmtMoney(price)}.`);
      return ok();
    }
    case 'RepairMachine': {
      const m = s.machines[c.machineId];
      if (!m) return fail('Nie masz takiej maszyny.');
      if (m.busyJobId) return fail('Maszyna pracuje.');
      const cost = repairCost(ctx, m.id);
      if (cost <= 0) return fail('Maszyna jest sprawna.');
      if (s.cash < cost) return fail(`Naprawa kosztuje ${fmtMoney(cost)}.`);
      addCash(ctx, -cost, 'repair', `Naprawa: ${ctx.content.machineName(m.defId)}`);
      m.condition = 100;
      ctx.events.push({ type: 'MachineRepaired', machineId: m.id, cost });
      return ok();
    }
    case 'BuyUsedMachine': {
      const l = (s.usedMachines ?? []).find((x) => x.id === c.listingId);
      if (!l) return fail('Ta oferta jest już nieaktualna.');
      if (s.cash < l.price) return fail(`Za mało pieniędzy: maszyna kosztuje ${fmtMoney(l.price)}.`);
      s.usedMachines = s.usedMachines.filter((x) => x !== l);
      return orderDelivery(
        ctx,
        `${ctx.content.machineName(l.defId)} (używany, stan ${l.condition}%)`,
        [],
        l.defId,
        l.price,
        ctx.content.balance.usedMarket.deliveryHours,
        'purchase-machine',
        { condition: l.condition, hours: l.hours },
      );
    }
    case 'SellMachine': {
      const m = s.machines[c.machineId];
      if (!m) return fail('Nie masz takiej maszyny.');
      if (m.busyJobId) return fail('Maszyna ma zaplanowaną pracę – poczekaj, aż wróci.');
      const price = dealerOffer(ctx, m.id);
      const name = ctx.content.machineName(m.defId);
      delete s.machines[m.id];
      addCash(ctx, price, 'machine-sell', `Sprzedaż maszyny: ${name}`);
      ctx.events.push({ type: 'MachineSold', machineId: m.id, price });
      log(ctx, `Sprzedano maszynę ${name} za ${fmtMoney(price)}.`, 'good');
      return ok();
    }
    case 'PlaceBuilding':
      return placeBuilding(ctx, c.defId, c.c, c.r, c.rot);
    case 'DemolishBuilding':
      return demolishBuilding(ctx, c.buildingId);
    case 'BuyAnimals':
      return buyAnimals(ctx, c.animalId, c.count);
    case 'SellAnimals':
      return sellAnimals(ctx, c.animalId, c.count, c.batchId);
    case 'CallVet':
      return callVet(ctx, c.animalId);
    case 'SetFeedBlocked':
      return setFeedBlocked(ctx, c.commodity, c.blocked);
    case 'HireWorker':
      return hireWorker(ctx, c.candidateId, tickToDate(s.clock.tick).day);
    case 'FireWorker':
      return fireWorker(ctx, c.workerId);
    case 'TakeLoan':
      return takeLoan(ctx, c.kind, c.amount, c.months);
    case 'RepayLoan':
      return repayLoan(ctx, c.loanId);
    case 'ApplySubsidy':
      return applySubsidy(ctx);
    case 'SoilTest':
      return soilTest(ctx, c.parcelIds);
    case 'BidTender':
      return bidTender(ctx, c.tenderId, c.amount);
    case 'WithdrawBid':
      return withdrawBid(ctx, c.tenderId);
    case 'Consolidate':
      return consolidate(ctx, c.parcelIds);
    case 'SplitField':
      return splitGroup(ctx, c.groupId);
    case 'LearnPerk':
      return learnPerk(ctx, c.perkId);
    case 'SetProcessor':
      return setProcessor(ctx, c.buildingId, { paused: c.paused, input: c.input });
    case 'RenameFarm':
      if (c.name.trim().length < 2) return fail('Nazwa musi mieć co najmniej 2 znaki.');
      s.meta.farmName = c.name.trim().slice(0, 40);
      return ok();
    case 'SetTheme':
      s.settings.theme = c.theme;
      return ok();
    case 'SetNameSet':
      s.settings.nameSet = c.nameSet;
      return ok();
  }
}

/** Wolne miejsce w zbiorniku paliwa (z uwzględnieniem dostaw w drodze). */
export function fuelTankFree(ctx: Ctx): number {
  let pending = 0;
  for (const j of ctx.state.jobs)
    if (j.data.kind === 'delivery')
      for (const it of j.data.items) if (it.commodity === 'diesel') pending += it.amount;
  return capacity(ctx, 'fuel') - (ctx.state.inventory.diesel ?? 0) - pending;
}

export function repairCost(ctx: Ctx, machineId: string): number {
  const m = ctx.state.machines[machineId]!;
  const def = ctx.content.machine(m.defId);
  const w = ctx.content.balance.wear;
  const hp = def.powerHp ?? def.requiredHp ?? 20;
  const missing = 100 - m.condition;
  // narzędzia liczyły się wg mocy wymaganej od ciągnika – tania brona kosztowała w naprawie więcej niż
  // nowa; koszt ograniczamy udziałem w cenie nowej maszyny
  const byHp = missing * hp * w.repairCostPerPointPerHp;
  const byPrice = (missing / 100) * def.price * w.repairMaxPriceShare;
  return Math.round(Math.min(byHp, byPrice));
}
