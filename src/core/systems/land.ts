import type { Ctx } from '../ctx';
import { log } from '../ctx';
import { rngNext, rngRange } from '../rng';
import { leaseRent } from './economy';
import { listingFactor, npcBuysListing, villageState } from './village';
import { parcelEntries } from '../parcelIndex';

/** Wycena działki: powierzchnia × cena ha dla klasy gleby × korekta za małą powierzchnię × koniunktura × szum. */
export function landValue(ctx: Ctx, parcelId: string, noise = 1): number {
  const p = ctx.world.parcel(parcelId);
  const perHa = ctx.content.balance.land.pricePerHa[p.soil] ?? 50000;
  const smallFactor = p.areaHa < 0.3 ? 1.15 : p.areaHa < 1 ? 1.05 : 1; // małe działki droższe za ha
  const base = p.landUse === 'arable' || p.landUse === 'meadow' ? perHa : perHa * 0.6;
  const index = ctx.state.economy?.landIndex ?? 1;
  return Math.max(1500, Math.round((p.areaHa * base * smallFactor * index * noise) / 50) * 50);
}

/** Czy działka sąsiaduje z ziemią gracza. */
export function isNeighborOfPlayer(ctx: Ctx, parcelId: string): boolean {
  return ctx.world.parcel(parcelId).neighbors.some((n) => ctx.state.parcels[n]?.owner === 'player');
}

/** Odwrotne sąsiedztwo: działka → działki, które mają ją na liście sąsiadów (raz na świat). */
const reverseNeighbors = new WeakMap<Ctx['world'], Map<string, string[]>>();
function sideOf(ctx: Ctx): Map<string, string[]> {
  let m = reverseNeighbors.get(ctx.world);
  if (!m) {
    m = new Map();
    for (const wp of ctx.world.world.parcels)
      for (const n of wp.neighbors) {
        const l = m.get(n);
        if (l) l.push(wp.id);
        else m.set(n, [wp.id]);
      }
    reverseNeighbors.set(ctx.world, m);
  }
  return m;
}

/** Zbiór działek, dla których isNeighborOfPlayer(…) jest prawdą – liczony od strony ziemi gracza. */
function neighborsOfPlayer(ctx: Ctx): Set<string> {
  const rev = sideOf(ctx);
  const out = new Set<string>();
  for (const [id, st] of parcelEntries(ctx.state))
    if (st.owner === 'player') for (const n of rev.get(id) ?? []) out.add(n);
  return out;
}

/** Wystawianie działek NPC na sprzedaż. Sąsiedzi gracza częściej (zachęta do scalania). */
export function refreshListings(ctx: Ctx, initial: boolean): void {
  const b = ctx.content.balance.land;
  // wyliczone raz: w pętli zmienia się tylko własność między sąsiadami NPC, nie ziemia gracza
  const nearPlayer = neighborsOfPlayer(ctx);
  const inTender = new Set(villageState(ctx).tenders.map((t) => t.parcelId));
  for (const [id, st] of parcelEntries(ctx.state)) {
    if (st.owner !== 'npc') continue;
    const wp = ctx.world.parcel(id);
    if (wp.landUse !== 'arable' && wp.landUse !== 'meadow') continue;
    if (inTender.has(id)) continue; // działka w przetargu KOWR
    const lf = listingFactor(ctx, id);
    const near = nearPlayer.has(id);
    const chance = (near ? b.neighborForSaleChance : b.forSaleChance) * lf;
    if (initial) {
      st.forSale = rngNext(ctx.state.rng) < chance;
    } else if (st.forSale) {
      if (rngNext(ctx.state.rng) < 0.03) {
        st.forSale = false; // kupił inny sąsiad
        npcBuysListing(ctx, id);
      }
    } else if (rngNext(ctx.state.rng) < chance * 0.04) {
      st.forSale = true;
    }
    if (st.forSale && (initial || st.askPrice === 0)) {
      st.askPrice = landValue(ctx, id, rngRange(ctx.state.rng, 0.92, 1.12));
    }
    if (!st.forSale) st.askPrice = 0;
    // oferty dzierżawy (rzadsze niż sprzedaż, częściej od sąsiadów gracza)
    const leaseChance = (near ? b.neighborForLeaseChance : b.forLeaseChance) * lf;
    if (st.forSale) st.leaseOffer = 0;
    else if (initial) st.leaseOffer = rngNext(ctx.state.rng) < leaseChance ? 1 : 0;
    else if (st.leaseOffer > 0) {
      if (rngNext(ctx.state.rng) < 0.03) st.leaseOffer = 0;
    } else if (rngNext(ctx.state.rng) < leaseChance * 0.04) st.leaseOffer = 1;
    if (st.leaseOffer > 0) st.leaseOffer = leaseRent(ctx, id);
  }
}

/** Przekazanie działki od sąsiada: jego uprawa i siano zostają u niego (bez darmowych plonów). */
export function takeOverFromNpc(ctx: Ctx, parcelId: string): void {
  const st = ctx.state.parcels[parcelId]!;
  const nr = ctx.world.parcel(parcelId).nr;
  if (st.crop) {
    log(
      ctx,
      `Sąsiad zebrał swoją uprawę (${ctx.content.crop(st.crop.cropId).name.toLowerCase()}) przed przekazaniem działki ${nr}.`,
    );
    st.crop = null;
    st.surface = 'stubble';
  }
  if (st.meadow) {
    st.meadow.swath = null;
    st.meadow.bales = null;
  }
}
