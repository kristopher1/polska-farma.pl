import type { MachineDef, Operation } from '../content/schema';
import type { Ctx } from '../ctx';
import { fmtAmount, log } from '../ctx';
import { storeProduce } from './buildings';
import { rngNext } from '../rng';
import type { BaleLot, FieldJobData, MeadowState, ParcelState } from '../state';
import { tickToDate } from '../time';
import { parcelEntries } from '../parcelIndex';

/**
 * Łąki i siano.
 *
 * Trawa przyrasta zależnie od temperatury (jak stopniodni) i klasy gleby. Po skoszeniu leży
 * pokos o wysokiej wilgotności, który schnie co dzień – szybciej po przetrząśnięciu, wolniej
 * w wale po zgrabieniu. Deszcz moczy pokos i obniża jakość. O tym, co wyjdzie z prasy,
 * decyduje wilgotność w chwili prasowania:
 *   ≤ hayMaxMoisture      → siano (kostki albo bele),
 *   ≤ haylageMaxMoisture  → sianokiszonka (tylko bele okrągłe, trzeba owinąć folią),
 *   wyżej                 → za mokro, prasować nie wolno.
 */

export const MEADOW_OPS: readonly Operation[] = ['mow', 'ted', 'rake', 'bale', 'wrap', 'collect'];
export const isMeadowOp = (op: Operation) => MEADOW_OPS.includes(op);

export function meadowState(ctx: Ctx, parcelId: string): MeadowState {
  const st = ctx.state.parcels[parcelId]!;
  st.meadow ??= { grassTph: 1.2, cutsThisYear: 0, swath: null, bales: null };
  return st.meadow;
}

/** Dzienna aktualizacja wszystkich łąk (wzrost, schnięcie, straty jakości, koszenie przez sąsiadów). */
export function meadowDaily(ctx: Ctx): void {
  const m = ctx.content.balance.meadow;
  const w = ctx.state.weather;
  const date = tickToDate(ctx.state.clock.tick);
  if (date.month === 1 && date.day === 1) {
    for (const [, st] of parcelEntries(ctx.state)) if (st.meadow) st.meadow.cutsThisYear = 0;
  }
  for (const wp of ctx.world.world.parcels) {
    if (wp.landUse !== 'meadow') continue;
    const st = ctx.state.parcels[wp.id]!;
    const md = meadowState(ctx, wp.id);
    if (st.crop?.cropId === 'grass') st.crop = null; // zapisy sprzed modułu łąk
    // wzrost trawy
    const soil = ctx.content.balance.soilYieldFactor[wp.soil] ?? 0.8;
    if (w.tempC > m.baseTempC) {
      const wet = w.rain ? 1.15 : 1;
      md.grassTph = Math.min(
        m.maxTph * soil,
        md.grassTph + (w.tempC - m.baseTempC) * m.growthPerDegree * soil * wet,
      );
    } else {
      md.grassTph = Math.max(0.3, md.grassTph * (1 - m.winterLossPerDay));
    }
    md.grassTph = round2(md.grassTph);
    dryAndDecay(ctx, md);
    if (st.owner === 'npc') npcMeadow(ctx, md, date.month);
  }
}

function dryAndDecay(ctx: Ctx, md: MeadowState): void {
  const m = ctx.content.balance.meadow;
  const w = ctx.state.weather;
  const s = md.swath;
  if (s) {
    if (w.rain) {
      s.moisture = Math.min(0.85, s.moisture + m.rainWetting);
      s.quality = Math.max(0.3, s.quality - m.rainQualityLoss);
    } else {
      const warm = Math.max(0.4, Math.min(1.5, w.tempC / 18));
      const sun = w.kind === 'sunny' ? 1.25 : w.kind === 'fog' ? 0.5 : 1;
      s.moisture = Math.max(0.12, s.moisture - m.dryPerDay[s.stage] * warm * sun);
    }
    s.quality = Math.max(0.3, s.quality - m.lyingQualityLossPerDay);
    s.moisture = round2(s.moisture);
    s.quality = round2(s.quality);
  }
  const b = md.bales;
  if (b) {
    if (b.commodity === 'haylage' && !b.wrapped) b.quality -= m.unwrappedHaylageLossPerDay;
    else if (!b.wrapped && w.rain) b.quality -= m.baleRainLossPerDay;
    b.quality = round2(Math.max(0.2, b.quality));
  }
}

/** Sąsiedzi koszą łąki w sezonie i od razu zbierają (tło – żeby mapa żyła). */
function npcMeadow(ctx: Ctx, md: MeadowState, month: number): void {
  const m = ctx.content.balance.meadow;
  if (month < 5 || month > 9 || md.grassTph < 2.2 || ctx.state.weather.rain) return;
  if (rngNext(ctx.state.rng) < m.npcMowChancePerDay) {
    md.grassTph = 0.2;
    md.cutsThisYear++;
  }
}

/** Czy zabieg łąkowy można wykonać – komunikat dla gracza albo null. */
export function meadowBlocker(ctx: Ctx, st: ParcelState, parcelId: string, op: Operation): string | null {
  const m = ctx.content.balance.meadow;
  const md = meadowState(ctx, parcelId);
  const s = md.swath;
  const b = md.bales;
  switch (op) {
    case 'mow':
      if (s) return 'Na łące leży pokos – najpierw go zgrab i zaprasuj.';
      if (b) return 'Na łące leżą bele – najpierw je zbierz.';
      if (md.grassTph < m.minMowTph)
        return `Za mało trawy do koszenia (${fmtTph(md.grassTph)}). Poczekaj, aż odrośnie.`;
      return null;
    case 'ted':
      if (!s) return 'Przetrząsa się skoszoną trawę – najpierw skoś łąkę.';
      return s.stage === 'raked' ? 'Trawa jest już zgrabiona w wał.' : null;
    case 'rake':
      if (!s) return 'Nie ma czego zgrabiać – najpierw skoś łąkę.';
      return s.stage === 'raked' ? 'Trawa jest już zgrabiona.' : null;
    case 'bale':
      if (!s) return 'Nie ma czego prasować.';
      if (s.stage !== 'raked') return 'Przed prasowaniem zgrab trawę w wały.';
      if (s.moisture > m.haylageMaxMoisture)
        return `Trawa jest za mokra nawet na sianokiszonkę (wilgotność ${pct(s.moisture)}). Poczekaj na pogodę.`;
      return null;
    case 'wrap':
      if (!b) return 'Na łące nie ma bel do owinięcia.';
      if (b.kind !== 'round') return 'Owija się tylko bele okrągłe.';
      return b.wrapped ? 'Bele są już owinięte.' : null;
    case 'collect':
      if (!b) return 'Na łące nie ma bel do zebrania.';
      if (b.commodity === 'haylage' && !b.wrapped)
        return 'Bele sianokiszonki trzeba najpierw owinąć folią – inaczej zgniją.';
      return null;
    default:
      return 'To jest łąka – tu kosi się trawę, nie orze.';
  }
}

/** Sprawdzenia zależne od wybranej maszyny (prasa kostkująca vs zwijająca, TUR do bel). */
export function meadowMachineBlocker(
  ctx: Ctx,
  parcelId: string,
  op: Operation,
  iDef: MachineDef,
): string | null {
  const m = ctx.content.balance.meadow;
  const md = meadowState(ctx, parcelId);
  if (op === 'bale' && md.swath) {
    if (iDef.baleKind === 'square' && md.swath.moisture > m.hayMaxMoisture)
      return (
        `Na kostki siana trawa musi być sucha (≤ ${pct(m.hayMaxMoisture)}), teraz ${pct(md.swath.moisture)}. ` +
        'Przetrząśnij i poczekaj albo prasuj w bele okrągłe na sianokiszonkę.'
      );
  }
  if (op === 'collect' && md.bales) {
    if (md.bales.kind === 'round' && iDef.category !== 'loader')
      return 'Bele okrągłe ładuje się ładowaczem TUR z chwytakiem.';
  }
  return null;
}

/** Czas pracy i materiały dla zabiegów, których nie liczy się przejazdami (owijanie, zbiór bel). */
export function meadowWorkOverride(
  ctx: Ctx,
  parcelId: string,
  op: Operation,
  travelH: number,
): { workH: number; refillH: number; inputs: { commodity: string; amount: number }[] } | null {
  const m = ctx.content.balance.meadow;
  const b = meadowState(ctx, parcelId).bales;
  if (!b) return null;
  if (op === 'wrap') {
    return {
      workH: (b.count * m.wrapMinPerBale) / 60,
      refillH: 0,
      inputs: [{ commodity: 'wrap-film', amount: Math.ceil(b.count * m.filmRollsPerBale * 10) / 10 }],
    };
  }
  if (op === 'collect') {
    const trips = Math.ceil(b.tons / m.trailerT);
    return {
      workH: (b.count * m.collectMinPerBale[b.kind]) / 60,
      // każdy dodatkowy kurs przyczepy to dojazd do siedliska i z powrotem + rozładunek
      refillH: Math.max(0, trips - 1) * (2 * travelH + 0.25),
      inputs: [],
    };
  }
  return null;
}

/** Skutek zabiegu łąkowego po zakończeniu pracy. */
export function applyMeadowEffect(ctx: Ctx, d: FieldJobData): void {
  const m = ctx.content.balance.meadow;
  const wp = ctx.world.parcel(d.parcelId);
  const md = meadowState(ctx, d.parcelId);
  const now = ctx.state.clock.tick;
  switch (d.op) {
    case 'mow': {
      const tons = round2(md.grassTph * wp.areaHa);
      md.swath = { stage: 'mown', tons, moisture: m.startMoisture, quality: 1, mownTick: now };
      md.grassTph = 0.15;
      md.cutsThisYear++;
      log(
        ctx,
        `Skoszono łąkę ${wp.nr}: ok. ${fmtAmount(tons, 't')} siana w pokosie (pokos ${md.cutsThisYear}).`,
      );
      break;
    }
    case 'ted':
      if (md.swath) {
        md.swath.stage = 'tedded';
        md.swath.moisture = round2(Math.max(0.12, md.swath.moisture - m.tedDryBonus));
      }
      break;
    case 'rake':
      if (md.swath) md.swath.stage = 'raked';
      break;
    case 'bale': {
      const s = md.swath;
      if (!s) break;
      const iDef = d.implementId ? ctx.content.machine(ctx.state.machines[d.implementId]!.defId) : null;
      const kind = iDef?.baleKind ?? 'square';
      const hay = s.moisture <= m.hayMaxMoisture;
      const commodity: BaleLot['commodity'] = hay ? 'hay' : 'haylage';
      const tons = round2(hay ? s.tons : s.tons * m.haylageMassFactor);
      const perBale = kind === 'square' ? m.bale.square.t : hay ? m.bale.round.t : m.bale.round.haylageT;
      const count = Math.max(1, Math.round(tons / perBale));
      md.bales = { kind, commodity, count, tons, quality: s.quality, wrapped: false, madeTick: now };
      md.swath = null;
      const what = kind === 'square' ? 'kostek' : 'bel';
      log(
        ctx,
        `Zaprasowano łąkę ${wp.nr}: ${count} ${what} ${hay ? 'siana' : 'sianokiszonki'} ` +
          `(${fmtAmount(tons, 't')}, jakość ${pct(s.quality)}).` +
          (hay ? '' : ' Owiń bele folią przed zbiorem.'),
        hay ? 'good' : 'info',
      );
      break;
    }
    case 'wrap':
      if (md.bales) md.bales.wrapped = true;
      break;
    case 'collect': {
      const b = md.bales;
      if (!b) break;
      // jakość przekłada się na ilość pełnowartościowej paszy w magazynie
      const amount = round2(b.tons * b.quality);
      storeProduce(ctx, b.commodity, amount);
      md.bales = null;
      log(
        ctx,
        `Zwieziono z łąki ${wp.nr} ${b.count} ${b.kind === 'square' ? 'kostek' : 'bel'}: ` +
          `${fmtAmount(amount, 't')} ${b.commodity === 'hay' ? 'siana' : 'sianokiszonki'} do magazynu.`,
        'good',
      );
      ctx.events.push({
        type: 'CropHarvested',
        parcelId: d.parcelId,
        commodity: b.commodity,
        amount,
        sold: false,
        value: 0,
      });
      break;
    }
  }
}

const round2 = (x: number) => Math.round(x * 100) / 100;
export const pct = (x: number) => `${Math.round(x * 100)}%`;
export const fmtTph = (x: number) => `${x.toLocaleString('pl-PL', { maximumFractionDigits: 1 })} t/ha`;
