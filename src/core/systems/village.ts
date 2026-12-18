import type { Ctx, Result } from '../ctx';
import { addCash, fail, fmtMoney, log, newId, ok } from '../ctx';
import { hashString } from '../rng';
import type { Farmer, Tender, VillageState } from '../state';
import { formatDate, TICKS_PER_DAY } from '../time';
import { isNeighborOfPlayer, landValue, takeOverFromNpc } from './land';
import { FIRST_M, LAST } from './workers';
import { consolidationDaily } from './consolidation';
import { parcelEntries } from '../parcelIndex';

/**
 * Wieś: sąsiedzi z gospodarstwami (każdy ma swoje działki), konkurencja o ziemię,
 * przetargi KOWR z ofertami w kopertach. Losowość wsi z hasha (nie zużywa RNG gry),
 * więc dodanie sąsiadów nie zmienia przebiegu reszty symulacji.
 */

/** Liczba z [0, 1) stała dla klucza. */
export function hrand(key: string): number {
  return (hashString(key) % 100000) / 100000;
}

export function villageState(ctx: Ctx): VillageState {
  return (ctx.state.village ??= { farmers: [], tenders: [], nextTenderTick: 0, groups: {} });
}

const isFarmland = (ctx: Ctx, id: string) => {
  const u = ctx.world.parcel(id).landUse;
  return u === 'arable' || u === 'meadow';
};

const STYLE_NAMES: Record<Farmer['style'], string> = {
  expander: 'powiększa gospodarstwo',
  steady: 'gospodaruje po swojemu',
  retiring: 'szykuje się na emeryturę',
};
export const farmerStyleName = (f: Farmer) => STYLE_NAMES[f.style];

/** Tworzy sąsiadów i przypisuje im działki (nowa gra i stare zapisy). Idempotentne. */
export function ensureVillage(ctx: Ctx): void {
  const v = villageState(ctx);
  const b = ctx.content.balance.village;
  const seed = ctx.state.meta.seed ?? 0;
  if (v.farmers.length === 0) {
    const used = new Set<string>();
    for (let i = 0; i < b.farmers; i++) {
      let name = '';
      for (let k = 0; k < 20 && (!name || used.has(name)); k++) {
        const f = FIRST_M[hashString(`vf:${seed}:${i}:${k}`) % FIRST_M.length]!;
        const l = LAST[hashString(`vl:${seed}:${i}:${k}`) % LAST.length]!;
        name = `${f} ${l}`;
      }
      used.add(name);
      const style: Farmer['style'] = i % 8 < 3 ? 'expander' : i % 8 < 6 ? 'steady' : 'retiring';
      v.farmers.push({
        id: `f${i + 1}`,
        name,
        style,
        strength: Math.round((0.8 + hrand(`vs:${seed}:${i}`) * 0.5) * 100) / 100,
      });
    }
  }
  // przypisanie działek: najbliższe „gniazdo” gospodarstwa
  const land = parcelEntries(ctx.state)
    .map(([id]) => id)
    .filter((id) => isFarmland(ctx, id));
  const missing = land.filter(
    (id) => ctx.state.parcels[id]!.owner === 'npc' && !ctx.state.parcels[id]!.npcId,
  );
  if (missing.length) {
    const seeds = [...land]
      .sort((a, c) => hashString(`seed:${seed}:${a}`) - hashString(`seed:${seed}:${c}`))
      .slice(0, v.farmers.length)
      .map((id) => ctx.world.parcel(id).centroid);
    for (const id of missing) {
      const c = ctx.world.parcel(id).centroid;
      let best = 0,
        bd = Infinity;
      seeds.forEach((s, i) => {
        const d = (s[0] - c[0]) ** 2 + (s[1] - c[1]) ** 2;
        if (d < bd) {
          bd = d;
          best = i;
        }
      });
      ctx.state.parcels[id]!.npcId = v.farmers[best]!.id;
    }
  }
  if (!v.nextTenderTick)
    v.nextTenderTick = ctx.state.clock.tick + Math.round((b.tenderEveryDays / 2) * TICKS_PER_DAY);
}

export function farmerById(ctx: Ctx, id: string | undefined): Farmer | null {
  return id ? (villageState(ctx).farmers.find((f) => f.id === id) ?? null) : null;
}

export function farmerOf(ctx: Ctx, parcelId: string): Farmer | null {
  const st = ctx.state.parcels[parcelId];
  return st?.owner === 'npc' ? farmerById(ctx, st.npcId) : null;
}

export function farmerHa(ctx: Ctx, farmerId: string): number {
  let ha = 0;
  for (const [id, st] of parcelEntries(ctx.state))
    if (st.owner === 'npc' && st.npcId === farmerId) ha += ctx.world.parcel(id).areaHa;
  return ha;
}

/** Mnożnik szansy wystawienia działki (emeryci sprzedają i wydzierżawiają częściej). */
export function listingFactor(ctx: Ctx, parcelId: string): number {
  return farmerOf(ctx, parcelId)?.style === 'retiring'
    ? ctx.content.balance.village.retiringListingFactor
    : 1;
}

/** Sąsiad, który kupi wystawioną działkę (najchętniej powiększający gospodarstwo). */
function pickBuyer(ctx: Ctx, parcelId: string, key: string): Farmer | null {
  const st = ctx.state.parcels[parcelId]!;
  const fs = villageState(ctx).farmers.filter((f) => f.id !== st.npcId && f.style !== 'retiring');
  if (!fs.length) return null;
  const w = fs.map((f) => (f.style === 'expander' ? 3 : 1) * f.strength);
  let r = hrand(key) * w.reduce((a, x) => a + x, 0);
  for (let i = 0; i < fs.length; i++) if ((r -= w[i]!) <= 0) return fs[i]!;
  return fs[fs.length - 1]!;
}

/** Działka z ogłoszenia kupiona przez sąsiada (wywoływane, gdy oferta znika z rynku). */
export function npcBuysListing(ctx: Ctx, parcelId: string): void {
  const st = ctx.state.parcels[parcelId]!;
  const buyer = pickBuyer(ctx, parcelId, `buy:${parcelId}:${ctx.state.clock.tick}`);
  if (!buyer) return;
  st.npcId = buyer.id;
  if (isNeighborOfPlayer(ctx, parcelId))
    log(ctx, `${buyer.name} kupił działkę ${ctx.world.parcel(parcelId).nr} obok Twojej ziemi.`, 'bad');
}

// ── przetargi KOWR ──

export function tenderFor(ctx: Ctx, parcelId: string): Tender | null {
  return villageState(ctx).tenders.find((t) => t.parcelId === parcelId) ?? null;
}

function openTender(ctx: Ctx): void {
  const v = villageState(ctx);
  const b = ctx.content.balance.village;
  const now = ctx.state.clock.tick;
  const cand = parcelEntries(ctx.state)
    .filter(
      ([id, st]) =>
        st.owner === 'npc' &&
        !st.forSale &&
        st.leaseOffer === 0 &&
        isFarmland(ctx, id) &&
        ctx.world.parcel(id).areaHa >= 0.15 &&
        !tenderFor(ctx, id),
    )
    .map(([id]) => id)
    // bliżej siedliska częściej (gracz ma szansę dojechać), z odrobiną losowości
    .sort(
      (a, c) =>
        ctx.world.parcel(a).distanceToFarmM * (0.5 + hrand(`t:${now}:${a}`)) -
        ctx.world.parcel(c).distanceToFarmM * (0.5 + hrand(`t:${now}:${c}`)),
    );
  const id = cand[0];
  if (!id) return;
  const startPrice = Math.max(1000, Math.round((landValue(ctx, id) * b.tenderStartFactor) / 100) * 100);
  const t: Tender = {
    id: newId(ctx, 'p'),
    parcelId: id,
    startPrice,
    openTick: now,
    deadlineTick: now + b.tenderDays * TICKS_PER_DAY,
    playerBid: null,
    deposit: 0,
  };
  v.tenders.push(t);
  const wp = ctx.world.parcel(id);
  log(
    ctx,
    `KOWR ogłasza przetarg na działkę ${wp.nr} (${wp.areaHa.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} ha, kl. ${wp.soil}): ` +
      `cena wywoławcza ${fmtMoney(startPrice)}, oferty do ${formatDate(t.deadlineTick)}.`,
    'good',
  );
}

export function tenderDeposit(ctx: Ctx, t: Tender): number {
  return Math.round(t.startPrice * ctx.content.balance.village.tenderDepositShare);
}

export function bidTender(ctx: Ctx, tenderId: string, amount: number): Result {
  const t = villageState(ctx).tenders.find((x) => x.id === tenderId);
  if (!t) return fail('Nie ma takiego przetargu.');
  if (ctx.state.clock.tick >= t.deadlineTick) return fail('Termin składania ofert minął.');
  if (!(amount >= t.startPrice))
    return fail(`Oferta nie może być niższa od ceny wywoławczej ${fmtMoney(t.startPrice)}.`);
  amount = Math.round(amount / 100) * 100;
  if (t.playerBid === null) {
    const dep = tenderDeposit(ctx, t);
    if (ctx.state.cash < dep) return fail(`Wadium wynosi ${fmtMoney(dep)}.`);
    addCash(ctx, -dep, 'tender', `Wadium – przetarg na działkę ${ctx.world.parcel(t.parcelId).nr}`);
    t.deposit = dep;
  }
  t.playerBid = amount;
  log(ctx, `Złożono ofertę ${fmtMoney(amount)} w przetargu na działkę ${ctx.world.parcel(t.parcelId).nr}.`);
  return ok();
}

export function withdrawBid(ctx: Ctx, tenderId: string): Result {
  const t = villageState(ctx).tenders.find((x) => x.id === tenderId);
  if (!t || t.playerBid === null) return fail('Nie masz oferty w tym przetargu.');
  if (ctx.state.clock.tick >= t.deadlineTick) return fail('Termin składania ofert minął.');
  if (t.deposit > 0) addCash(ctx, t.deposit, 'tender', 'Zwrot wadium (wycofanie oferty)');
  t.playerBid = null;
  t.deposit = 0;
  return ok();
}

/** Oferty sąsiadów w kopertach (stałe dla przetargu). */
export function npcBids(ctx: Ctx, t: Tender): { farmer: Farmer; amount: number }[] {
  const b = ctx.content.balance.village;
  const fs = villageState(ctx).farmers.filter((f) => f.style !== 'retiring');
  const n = b.bidders[0] + Math.floor(hrand(`bn:${t.id}`) * (b.bidders[1] - b.bidders[0] + 1));
  const out: { farmer: Farmer; amount: number }[] = [];
  const pool = [...fs].sort((a, c) => hrand(`bp:${t.id}:${a.id}`) - hrand(`bp:${t.id}:${c.id}`));
  for (const f of pool.slice(0, n)) {
    const k = b.bidRange[0] + hrand(`bv:${t.id}:${f.id}`) * (b.bidRange[1] - b.bidRange[0]);
    // sąsiad, którego ziemia przylega, licytuje wyżej
    const adj = ctx.world.parcel(t.parcelId).neighbors.some((id) => ctx.state.parcels[id]?.npcId === f.id);
    out.push({
      farmer: f,
      amount: Math.round((t.startPrice * k * f.strength * (adj ? 1.08 : 1)) / 100) * 100,
    });
  }
  return out.filter((o) => o.amount >= t.startPrice).sort((a, c) => c.amount - a.amount);
}

function resolveTender(ctx: Ctx, t: Tender): void {
  const v = villageState(ctx);
  v.tenders = v.tenders.filter((x) => x !== t);
  const st = ctx.state.parcels[t.parcelId]!;
  const wp = ctx.world.parcel(t.parcelId);
  const bids = npcBids(ctx, t);
  const best = bids[0];
  const protocol =
    bids.map((b) => `${b.farmer.name} ${fmtMoney(b.amount)}`).join(', ') || 'brak ofert sąsiadów';
  const playerWins = t.playerBid !== null && (!best || t.playerBid > best.amount);
  if (playerWins) {
    const rest = t.playerBid! - t.deposit;
    if (ctx.state.cash < rest || st.owner !== 'npc') {
      log(
        ctx,
        `Wygrałeś przetarg na działkę ${wp.nr}, ale nie dopłaciłeś ${fmtMoney(rest)} – wadium przepada.`,
        'bad',
      );
      if (best) st.npcId = best.farmer.id;
      return;
    }
    addCash(ctx, -rest, 'land-buy', `Przetarg KOWR – działka ${wp.nr} (po odliczeniu wadium)`);
    takeOverFromNpc(ctx, t.parcelId);
    st.owner = 'player';
    st.forSale = false;
    st.askPrice = 0;
    st.leaseOffer = 0;
    delete st.npcId;
    ctx.events.push({ type: 'ParcelBought', parcelId: t.parcelId, price: t.playerBid! });
    log(
      ctx,
      `Wygrałeś przetarg na działkę ${wp.nr} za ${fmtMoney(t.playerBid!)}. Oferty sąsiadów: ${protocol}.`,
      'good',
    );
    return;
  }
  if (t.playerBid !== null) {
    addCash(ctx, t.deposit, 'tender', `Zwrot wadium – przetarg na działkę ${wp.nr}`);
    log(
      ctx,
      `Przetarg na działkę ${wp.nr} wygrał ${best!.farmer.name} (${fmtMoney(best!.amount)}). Twoja oferta: ${fmtMoney(t.playerBid)}. Wadium zwrócone.`,
      'bad',
    );
  } else if (best && isNeighborOfPlayer(ctx, t.parcelId)) {
    log(ctx, `Przetarg na działkę ${wp.nr} wygrał ${best.farmer.name} (${fmtMoney(best.amount)}).`);
  }
  if (best) st.npcId = best.farmer.id;
}

/** Codziennie: nowe przetargi i rozstrzygnięcia. */
export function villageDaily(ctx: Ctx): void {
  ensureVillage(ctx); // działki oddane przez gracza wracają do najbliższego sąsiada
  consolidationDaily(ctx);
  const v = villageState(ctx);
  const now = ctx.state.clock.tick;
  for (const t of [...v.tenders]) if (now >= t.deadlineTick) resolveTender(ctx, t);
  if (now >= v.nextTenderTick) {
    openTender(ctx);
    const b = ctx.content.balance.village;
    const jitter = 0.7 + hrand(`next:${now}`) * 0.6;
    v.nextTenderTick = now + Math.round(b.tenderEveryDays * jitter * TICKS_PER_DAY);
  }
}
