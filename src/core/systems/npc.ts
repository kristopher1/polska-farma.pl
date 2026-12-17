import type { Ctx } from '../ctx';
import { rngNext } from '../rng';
import { inWindow, tickToDate } from '../time';

/**
 * Uproszczone gospodarstwa sąsiadów: same sieją w oknie siewu, zbierają dojrzałe uprawy
 * i jesienią orzą ścierniska. Dzięki temu mapa „żyje” przez cały rok.
 */
export function npcDaily(ctx: Ctx): void {
  const doy = tickToDate(ctx.state.clock.tick).dayOfYear;
  const month = tickToDate(ctx.state.clock.tick).month;
  const rng = ctx.state.rng;
  const sowable = ctx.content.crops.filter(
    (c) => c.id !== 'grass' && inWindow(doy, c.sowWindow[0], c.sowWindow[1]),
  );
  for (const [id, st] of Object.entries(ctx.state.parcels)) {
    if (st.owner !== 'npc') continue;
    const wp = ctx.world.parcel(id);
    if (wp.landUse === 'meadow') {
      if (st.crop && st.crop.stage >= 5 && rngNext(rng) < 0.15) {
        st.crop = { ...st.crop, gdd: 0, stage: 0 }; // pokos – trawa odrasta
      }
      continue;
    }
    if (wp.landUse !== 'arable') continue;
    if (st.crop) {
      if (st.crop.stage >= 5 && rngNext(rng) < 0.12) {
        st.crop = null;
        st.surface = 'stubble';
      }
    } else if (
      sowable.length &&
      (st.surface === 'ploughed' || st.surface === 'cultivated') &&
      rngNext(rng) < 0.08
    ) {
      const def = sowable[Math.floor(rngNext(rng) * sowable.length)]!;
      st.crop = {
        cropId: def.id,
        sownTick: ctx.state.clock.tick,
        gdd: 0,
        stage: 0,
        sowFactor: 1,
        fertilized: true,
        sprayed: true,
        rainDays: 0,
        growDays: 0,
      };
      st.surface = 'sown';
    } else if (st.surface === 'stubble' && (month >= 8 || month <= 4) && rngNext(rng) < 0.04) {
      st.surface = 'ploughed';
    }
  }
}
