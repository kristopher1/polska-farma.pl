import type { Ctx, Result } from '../ctx';
import { addCash, fail, fmtMoney, log, newId, ok } from '../ctx';
import type { FieldGroup } from '../state';
import { formatDate, TICKS_PER_DAY } from '../time';
import { villageState } from './village';

/**
 * Scalanie: sąsiadujące działki gracza (własne, orne) łączone w jedno pole robocze.
 * Jeden przejazd zamiast kilku – mniej dojazdów i nawrotów, szersze maszyny wykorzystane w pełni.
 * Procedura geodezyjna trwa; pole działa jako całość dopiero po jej zakończeniu, gdy stan
 * wszystkich działek jest jednakowy.
 */

export function groupOf(ctx: Ctx, parcelId: string): FieldGroup | null {
  const gid = ctx.state.parcels[parcelId]?.groupId;
  return gid ? (villageState(ctx).groups[gid] ?? null) : null;
}

export function groupActive(ctx: Ctx, g: FieldGroup | null): g is FieldGroup {
  if (!g || ctx.state.clock.tick < g.readyTick) return false;
  const k = stateKey(ctx, g.parcels[0]!);
  return g.parcels.every((id) => ctx.state.parcels[id]?.groupId === g.id && stateKey(ctx, id) === k);
}

/** Działki pracowane razem z daną (aktywne pole scalone albo sama działka). */
export function fieldMembers(ctx: Ctx, parcelId: string): string[] {
  const g = groupOf(ctx, parcelId);
  return groupActive(ctx, g) ? g.parcels : [parcelId];
}

/** Geometria pola roboczego: suma powierzchni, długość średnia ważona, szerokość z pola. */
export function fieldGeom(ctx: Ctx, parcelId: string): { areaHa: number; widthM: number; lengthM: number } {
  const ids = fieldMembers(ctx, parcelId);
  if (ids.length === 1) {
    const wp = ctx.world.parcel(parcelId);
    return { areaHa: wp.areaHa, widthM: wp.widthM, lengthM: wp.lengthM };
  }
  let area = 0,
    lw = 0;
  for (const id of ids) {
    const wp = ctx.world.parcel(id);
    area += wp.areaHa;
    lw += wp.lengthM * wp.areaHa;
  }
  const L = lw / area;
  const W = (area * 10000) / L;
  // praca wzdłuż dłuższego boku scalonego pola
  return { areaHa: area, widthM: Math.min(W, L), lengthM: Math.max(W, L) };
}

function stateKey(ctx: Ctx, id: string): string {
  const st = ctx.state.parcels[id]!;
  return `${st.surface}|${st.crop?.cropId ?? ''}|${st.crop?.stage ?? ''}|${st.crop?.fertilized ?? ''}|${st.crop?.sprayed ?? ''}|${!!st.manured}`;
}

export function consolidationBlocker(ctx: Ctx, ids: string[]): string | null {
  const uniq = [...new Set(ids)];
  if (uniq.length < 2) return 'Zaznacz co najmniej dwie sąsiadujące działki.';
  for (const id of uniq) {
    const st = ctx.state.parcels[id];
    const nr = ctx.world.parcel(id).nr;
    if (!st || st.owner !== 'player') return `Działka ${nr} nie jest Twoja.`;
    if (st.lease) return `Działka ${nr} jest dzierżawiona – scala się tylko własną ziemię.`;
    if (ctx.world.parcel(id).landUse !== 'arable') return `Działka ${nr} nie jest gruntem ornym.`;
    if (st.groupId) return `Działka ${nr} należy już do pola scalonego.`;
    if (st.busyJobId) return `Na działce ${nr} trwa praca.`;
  }
  // spójność: każda działka osiągalna przez sąsiedztwo w obrębie zaznaczenia
  const set = new Set(uniq);
  const seen = new Set([uniq[0]!]);
  const stack = [uniq[0]!];
  while (stack.length) {
    const id = stack.pop()!;
    // sąsiedztwo w danych bywa jednostronne – sprawdzamy w obie strony
    const adj = uniq.filter(
      (o) => ctx.world.parcel(id).neighbors.includes(o) || ctx.world.parcel(o).neighbors.includes(id),
    );
    for (const n of adj)
      if (set.has(n) && !seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
  }
  if (seen.size !== set.size) return 'Działki muszą do siebie przylegać.';
  const k = stateKey(ctx, uniq[0]!);
  if (uniq.some((id) => stateKey(ctx, id) !== k))
    return 'Stan działek musi być jednakowy (ta sama uprawa i zabiegi albo ściernisko/orka).';
  return null;
}

export function consolidationCost(ctx: Ctx, n: number): number {
  const b = ctx.content.balance.village;
  return b.consolidationFee + b.consolidationPerParcel * n;
}

export function consolidate(ctx: Ctx, ids: string[]): Result {
  const block = consolidationBlocker(ctx, ids);
  if (block) return fail(block);
  const uniq = [...new Set(ids)];
  const cost = consolidationCost(ctx, uniq.length);
  if (ctx.state.cash < cost) return fail(`Scalanie kosztuje ${fmtMoney(cost)} (geodeta i opłaty).`);
  addCash(
    ctx,
    -cost,
    'consolidation',
    `Scalanie działek ${uniq.map((id) => ctx.world.parcel(id).nr).join(', ')}`,
  );
  const g: FieldGroup = {
    id: newId(ctx, 'g'),
    parcels: uniq,
    readyTick: ctx.state.clock.tick + ctx.content.balance.village.consolidationDays * TICKS_PER_DAY,
  };
  villageState(ctx).groups[g.id] = g;
  for (const id of uniq) ctx.state.parcels[id]!.groupId = g.id;
  log(
    ctx,
    `Zlecono scalenie działek ${uniq.map((id) => ctx.world.parcel(id).nr).join(', ')} – geodeta skończy ok. ${formatDate(g.readyTick)}. ` +
      `Do tego czasu uprawiaj je jednakowo.`,
    'good',
  );
  return ok();
}

export function splitGroup(ctx: Ctx, groupId: string): Result {
  const v = villageState(ctx);
  const g = v.groups[groupId];
  if (!g) return fail('Nie ma takiego pola scalonego.');
  if (g.parcels.some((id) => ctx.state.parcels[id]?.busyJobId)) return fail('Na polu trwa praca.');
  for (const id of g.parcels) {
    const st = ctx.state.parcels[id];
    if (st?.groupId === g.id) delete st.groupId;
  }
  delete v.groups[groupId];
  log(
    ctx,
    `Pole scalone podzielone z powrotem na działki ${g.parcels.map((id) => ctx.world.parcel(id).nr).join(', ')}.`,
  );
  return ok();
}

/** Codziennie: koniec procedury (pole działa, jeśli stan działek jest jednakowy). */
export function consolidationDaily(ctx: Ctx): void {
  const now = ctx.state.clock.tick;
  for (const g of Object.values(villageState(ctx).groups)) {
    if (now < g.readyTick || g.readyTick < 0) continue;
    // działka sprzedana lub oddana – grupa się rozpada
    if (g.parcels.some((id) => ctx.state.parcels[id]?.owner !== 'player')) {
      splitGroup(ctx, g.id);
      continue;
    }
    const busy = g.parcels.some((id) => ctx.state.parcels[id]?.busyJobId);
    const same = g.parcels.every((id) => stateKey(ctx, id) === stateKey(ctx, g.parcels[0]!));
    if (busy) continue;
    if (!same) {
      if ((now - g.readyTick) % (7 * TICKS_PER_DAY) < TICKS_PER_DAY)
        log(
          ctx,
          'Scalone pole czeka: wyrównaj stan działek (te same zabiegi), aby pracować je razem.',
          'bad',
        );
      continue;
    }
    if (now - g.readyTick < TICKS_PER_DAY)
      log(
        ctx,
        `Scalanie zakończone: działki ${g.parcels.map((id) => ctx.world.parcel(id).nr).join(', ')} to jedno pole.`,
        'good',
      );
  }
}
