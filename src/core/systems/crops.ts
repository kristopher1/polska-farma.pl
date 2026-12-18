import { perk } from './skills';
import { parcelPh, phFactor } from './agronomy';
import type { Ctx } from '../ctx';
import { log } from '../ctx';
import { rngNormal } from '../rng';
import type { CropState } from '../state';
import { daysLate, tickToDate } from '../time';
import { parcelEntries } from '../parcelIndex';

export const STAGE_NAMES = [
  'Wschody',
  'Krzewienie',
  'Strzelanie w źdźbło',
  'Kłoszenie / kwitnienie',
  'Dojrzewanie',
  'Dojrzałe',
];

/** Faza = liczba przekroczonych progów stopniodni (0…5). 5 = gotowe do zbioru. */
export function stageFor(gdd: number, thresholds: number[]): number {
  let s = 0;
  for (const t of thresholds) if (gdd >= t) s++;
  return Math.min(5, s);
}

/** Codzienny wzrost wszystkich upraw: stopniodni z temperatury dnia. */
export function growCrops(ctx: Ctx): void {
  const { tempC, rain } = ctx.state.weather;
  for (const [id, p] of parcelEntries(ctx.state)) {
    const c = p.crop;
    if (!c || c.stage >= 5) continue;
    const def = ctx.content.crop(c.cropId);
    c.gdd += Math.max(0, tempC - def.baseTempC);
    c.growDays++;
    if (rain) c.rainDays++;
    const stage = stageFor(c.gdd, def.stagesGdd);
    if (stage !== c.stage) {
      c.stage = stage;
      if (p.owner === 'player') {
        ctx.events.push({ type: 'CropStageChanged', parcelId: id, stage });
        if (stage === 5)
          log(ctx, `${def.name} na działce ${ctx.world.parcel(id).nr} gotowa do zbioru.`, 'good');
      }
    }
  }
}

/** Mnożnik terminowości siewu (spóźniony siew obniża plon). */
export function sowTimingFactor(ctx: Ctx, cropId: string, tick: number): number {
  const def = ctx.content.crop(cropId);
  const late = daysLate(tickToDate(tick).dayOfYear, def.sowWindow[0], def.sowWindow[1]);
  return Math.max(0.5, 1 - late * ctx.content.balance.yield.lateSowPerDay);
}

/**
 * Plon [t/ha] = bazowy × gleba × siew (uprawa przedsiewna, terminowość) × nawożenie × ochrona
 * × pogoda sezonu × losowy szum. Pominięcie zabiegu zawsze obniża plon.
 */
export function yieldPerHa(ctx: Ctx, parcelId: string, c: CropState): number {
  const def = ctx.content.crop(c.cropId);
  const b = ctx.content.balance;
  const soil = b.soilYieldFactor[ctx.world.parcel(parcelId).soil] ?? 1;
  const fert = c.fertilized ? 1 : b.yield.noFertilizer;
  const spray = c.sprayed || def.sprayLPerHa === 0 ? 1 : b.yield.noSpray;
  // pogoda: optimum ~35% dni z opadem w okresie wegetacji; susza i nadmiar wody szkodzą
  const rainFrac = c.growDays > 0 ? c.rainDays / c.growDays : 0.35;
  const weather = Math.max(0.75, Math.min(1.08, 1.08 - Math.abs(rainFrac - 0.35) * 1.2));
  const noise = Math.max(0.85, Math.min(1.15, rngNormal(ctx.state.rng, 1, b.yield.noise)));
  const diff = b.difficulty[ctx.state.meta.difficulty ?? 'normal'].yield;
  // płodozmian i odczyn: mnożnik ustalony przy siewie (agro); pH działa w trakcie wegetacji
  const agro = (c.rotation ?? 1) * phFactor(ctx, def, parcelPh(ctx, parcelId));
  return (
    def.baseYieldTph *
    soil *
    c.sowFactor *
    fert *
    spray *
    weather *
    noise *
    diff *
    agro *
    (1 + perk(ctx, 'yield'))
  );
}
