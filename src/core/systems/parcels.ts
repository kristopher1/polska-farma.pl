import type { Ctx } from '../ctx';
import { log } from '../ctx';
import { hashString } from '../rng';
import type { ParcelState } from '../state';
import { tickToDate } from '../time';
import { invalidateParcelIndex } from '../parcelIndex';

/**
 * Stany działek, których brakuje w zapisie (świat powiększony o nowy obręb, np. Latyczów).
 * Losowość z hasha id działki – wczytanie zapisu nie zmienia przebiegu reszty gry.
 */
export function ensureParcels(ctx: Ctx): number {
  const s = ctx.state;
  const year = tickToDate(s.clock.tick).year;
  const prev = ['wheat-winter', 'rye-winter', 'barley-spring', 'potato', 'rapeseed-winter', 'corn'];
  let added = 0;
  const names = new Set<string>();
  for (const wp of ctx.world.world.parcels) {
    if (s.parcels[wp.id]) continue;
    const st: ParcelState = {
      owner: 'npc',
      forSale: false,
      askPrice: 0,
      leaseOffer: 0,
      surface: hashString(`surf:${wp.id}`) % 2 ? 'stubble' : 'ploughed',
      crop: null,
      busyJobId: null,
      lastOps: [],
    };
    if (wp.landUse === 'meadow') {
      st.surface = 'grass';
      st.meadow = { grassTph: 0.6, cutsThisYear: 0, swath: null, bales: null };
    }
    if (wp.landUse === 'arable')
      st.history = [{ cropId: prev[hashString(`prev:${wp.id}`) % prev.length]!, year: year - 1 }];
    s.parcels[wp.id] = st;
    added++;
    const ob = ctx.world.world.obreby?.find((o) => o.id === wp.obreb);
    if (ob) names.add(ob.name);
  }
  if (added > 0) invalidateParcelIndex(s);
  if (added > 0 && Object.keys(s.parcels).length > added)
    log(
      ctx,
      `Mapa powiększona${names.size ? ` o obręb ${[...names].join(', ')}` : ''}: ${added} nowych działek sąsiadów – do kupienia, dzierżawy i w przetargach.`,
      'good',
    );
  return added;
}
