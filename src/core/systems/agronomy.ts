import type { Ctx, Result } from '../ctx';
import { addCash, fail, fmtMoney, log, ok } from '../ctx';
import type { CropDef } from '../content/schema';
import { hashString } from '../rng';
import { formatDate, tickToDate, TICKS_PER_DAY } from '../time';

/**
 * Agronomia: płodozmian (przedplon zmienia plon) i odczyn gleby (pH). Stan startowy pH jest
 * stały dla działki (hash id), zmienia go nawożenie, zbiór i wapnowanie. Gracz zna pH dopiero
 * po badaniu gleby – ukryte pH i tak działa na plon.
 */

const round1 = (x: number) => Math.round(x * 10) / 10;

export function initialPh(ctx: Ctx, parcelId: string): number {
  const a = ctx.content.balance.agronomy;
  const base = a.phBySoil[ctx.world.parcel(parcelId).soil] ?? 5.8;
  const u = (hashString(`ph:${parcelId}`) % 1000) / 1000; // 0..1
  return round1(base + (u * 2 - 1) * a.phNoise);
}

export function parcelPh(ctx: Ctx, parcelId: string): number {
  return ctx.state.parcels[parcelId]?.ph ?? initialPh(ctx, parcelId);
}

export function changePh(ctx: Ctx, parcelId: string, delta: number): void {
  const st = ctx.state.parcels[parcelId];
  if (!st) return;
  const a = ctx.content.balance.agronomy;
  st.ph = Math.round(Math.max(4, Math.min(a.phMax, parcelPh(ctx, parcelId) + delta)) * 100) / 100;
}

/** Mnożnik plonu za odczyn gleby. */
export function phFactor(ctx: Ctx, crop: CropDef, ph: number): number {
  const a = ctx.content.balance.agronomy;
  const [lo, hi] = crop.phRange;
  const f = ph < lo ? 1 - a.phLowPenalty * (lo - ph) : ph > hi ? 1 - a.phHighPenalty * (ph - hi) : 1;
  return Math.max(a.phMinFactor, f);
}

export function lastCrop(ctx: Ctx, parcelId: string): CropDef | null {
  const h = ctx.state.parcels[parcelId]?.history?.[0];
  return h ? ctx.content.crop(h.cropId) : null;
}

/** Mnożnik plonu za przedplon i krótki opis (do podpowiedzi). */
export function rotationFactor(ctx: Ctx, parcelId: string, crop: CropDef): { f: number; why: string } {
  const a = ctx.content.balance.agronomy;
  const prev = lastCrop(ctx, parcelId);
  if (!prev) return { f: 1, why: 'przedplon nieznany' };
  const p = prev.name.toLowerCase();
  if (prev.id === crop.id && crop.group !== 'grass')
    return { f: a.sameCrop, why: `ta sama uprawa po sobie (${p})` };
  if (crop.group === 'cereal' && prev.group === 'cereal')
    return { f: a.cerealAfterCereal, why: `zboże po zbożu (${p})` };
  if (crop.group === 'corn' && prev.group === 'corn')
    return { f: a.cornAfterCorn, why: `kukurydza po kukurydzy` };
  if (crop.group === 'cereal' && (prev.group === 'oilseed' || prev.group === 'root'))
    return { f: a.cerealAfterBreak, why: `dobry przedplon (${p})` };
  if ((crop.group === 'oilseed' || crop.group === 'root') && prev.group === 'cereal')
    return { f: a.breakAfterCereal, why: `zmianowanie po zbożu (${p})` };
  return { f: 1, why: `przedplon: ${p}` };
}

/** Łączny mnożnik agronomiczny dla nowej uprawy (do podglądu w oknie siewu). */
export function agronomyFactor(ctx: Ctx, parcelId: string, crop: CropDef): number {
  return rotationFactor(ctx, parcelId, crop).f * phFactor(ctx, crop, parcelPh(ctx, parcelId));
}

export function recordHarvest(ctx: Ctx, parcelId: string, cropId: string): void {
  const st = ctx.state.parcels[parcelId];
  if (!st) return;
  const a = ctx.content.balance.agronomy;
  const h = (st.history ??= []);
  h.unshift({ cropId, year: tickToDate(ctx.state.clock.tick).year });
  h.length = Math.min(h.length, a.historyYears);
  changePh(ctx, parcelId, -a.harvestAcid);
}

export function applyLime(ctx: Ctx, parcelId: string): void {
  changePh(ctx, parcelId, ctx.content.balance.agronomy.limeRaise);
}

export function soilTestValid(ctx: Ctx, parcelId: string): boolean {
  const t = ctx.state.parcels[parcelId]?.soilTest;
  if (!t) return false;
  return ctx.state.clock.tick - t.tick < ctx.content.balance.agronomy.soilTestYears * 365 * TICKS_PER_DAY;
}

/** pH znane graczowi (aktualne, jeśli badanie jest ważne) albo null. */
export function knownPh(ctx: Ctx, parcelId: string): number | null {
  return ctx.state.parcels[parcelId]?.soilTest ? round1(parcelPh(ctx, parcelId)) : null;
}

export function soilTest(ctx: Ctx, parcelIds: string[]): Result {
  const a = ctx.content.balance.agronomy;
  const ids = parcelIds.filter((id) => {
    const st = ctx.state.parcels[id];
    const u = ctx.world.parcel(id).landUse;
    return st?.owner === 'player' && (u === 'arable' || u === 'meadow') && !soilTestValid(ctx, id);
  });
  if (ids.length === 0) return fail('Brak działek do badania (Twoje grunty bez aktualnego badania).');
  const cost = a.soilTestCost * ids.length;
  if (ctx.state.cash < cost) return fail(`Badanie kosztuje ${fmtMoney(cost)}.`);
  addCash(ctx, -cost, 'soil-test', `Badanie gleby (${ids.length} dz.)`);
  const now = ctx.state.clock.tick;
  const low: string[] = [];
  for (const id of ids) {
    const ph = round1(parcelPh(ctx, id));
    ctx.state.parcels[id]!.soilTest = { tick: now, ph };
    if (ph < 5.6) low.push(`${ctx.world.parcel(id).nr} (pH ${ph.toFixed(1)})`);
  }
  log(
    ctx,
    `Wyniki badania gleby (${formatDate(now)}): ${ids.length} dz.` +
      (low.length ? ` Kwaśne – zalecane wapnowanie: ${low.join(', ')}.` : ' Odczyn w normie.'),
    low.length ? 'bad' : 'good',
  );
  return ok();
}

export function phLabel(ph: number): string {
  if (ph < 4.6) return 'bardzo kwaśna';
  if (ph < 5.6) return 'kwaśna';
  if (ph < 6.6) return 'lekko kwaśna';
  if (ph < 7.3) return 'obojętna';
  return 'zasadowa';
}
