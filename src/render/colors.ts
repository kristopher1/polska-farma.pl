import type { SoilClass } from '../core/content/schema';
import type { ParcelState } from '../core/state';
import type { WorldParcel } from '../core/world';

export type MapLayer = 'crops' | 'ownership' | 'soil' | 'ph' | 'work' | 'price';
export const LAYER_NAMES: Record<MapLayer, string> = {
  crops: 'Uprawy',
  ownership: 'Własność',
  soil: 'Gleba (szac.)',
  ph: 'Odczyn (pH)',
  work: 'Stan prac',
  price: 'Ceny ziemi',
};

export function hex(s: string): number {
  return parseInt(s.replace('#', ''), 16);
}
export function mix(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255,
    ag = (a >> 8) & 255,
    ab = a & 255;
  const br = (b >> 16) & 255,
    bg = (b >> 8) & 255,
    bb = b & 255;
  const k = Math.max(0, Math.min(1, t));
  return (
    (Math.round(ar + (br - ar) * k) << 16) |
    (Math.round(ag + (bg - ag) * k) << 8) |
    Math.round(ab + (bb - ab) * k)
  );
}

export const PAL = {
  ground: 0x3a4a2c,
  stubble: 0xd2b878,
  ploughed: 0x7a5534,
  furrow: 0x553820,
  cultivated: 0x9b7748,
  seedling: 0x9cc25a,
  green: 0x5aa23c,
  meadow: 0x7db85a,
  forest: 0x2f6a34,
  built: 0x9a9184,
  water: 0x3d86c6,
  road: 0xa8a092,
  context: 0x4a5a3a,
  snow: 0xe9eef2,
  player: 0xf2c94c,
  forSale: 0x56a0e0,
  leased: 0xe08a3c,
  forLease: 0x9b7fd1,
  npc: 0x5b6150,
};

const SOIL_COLORS: Record<SoilClass, number> = {
  I: 0x3d2a1a,
  II: 0x553a20,
  IIIa: 0x6e4c28,
  IIIb: 0x876234,
  IVa: 0xa07b45,
  IVb: 0xb59457,
  V: 0xc9ae74,
  VI: 0xddd09c,
};

export interface FillStyle {
  color: number;
  stripe: number | null;
  spacing: number;
  stripeAlpha: number;
  /** Grubość prążka względem odstępu (wały siana są grube). */
  stripeWeight?: number;
  /** Bele leżące na działce. */
  bales?: { kind: 'square' | 'round'; color: number; count: number };
}

/** Rozjaśnienie (k>0) lub przyciemnienie (k<0) koloru. */
export function shade(c: number, k: number): number {
  return k >= 0 ? mix(c, 0xffffff, k) : mix(c, 0x000000, -k);
}

/** Kolor i „tekstura” (prążki wzdłuż dłuższego boku) działki w zależności od stanu i warstwy. */
export function parcelStyle(
  wp: WorldParcel,
  st: ParcelState | undefined,
  layer: MapLayer,
  cropColor: (id: string) => number,
  month: number,
  snow: boolean,
): FillStyle {
  if (!st) return { color: PAL.context, stripe: null, spacing: 0, stripeAlpha: 0 };
  if (layer === 'ownership') {
    const c =
      st.owner === 'player'
        ? st.lease
          ? PAL.leased
          : PAL.player
        : st.forSale
          ? PAL.forSale
          : st.leaseOffer > 0
            ? PAL.forLease
            : PAL.npc;
    return { color: c, stripe: null, spacing: 0, stripeAlpha: 0 };
  }
  if (layer === 'soil') return { color: SOIL_COLORS[wp.soil], stripe: null, spacing: 0, stripeAlpha: 0 };
  if (layer === 'ph') {
    // tylko zbadane działki gracza; reszta wyszarzona
    if (!st.soilTest || st.owner !== 'player')
      return { color: PAL.npc, stripe: null, spacing: 0, stripeAlpha: 0 };
    return { color: phColor(st.ph ?? st.soilTest.ph), stripe: null, spacing: 0, stripeAlpha: 0 };
  }
  if (layer === 'work') {
    const c = st.busyJobId
      ? 0xe67e22
      : st.owner !== 'player'
        ? 0x3c4234
        : st.crop?.stage === 5
          ? 0xf1c40f
          : st.crop
            ? 0x4f8f34
            : 0x8c6c44;
    return { color: c, stripe: null, spacing: 0, stripeAlpha: 0 };
  }
  if (layer === 'price') {
    if (!st.forSale)
      return { color: st.owner === 'player' ? 0x6b5a2a : 0x3c4234, stripe: null, spacing: 0, stripeAlpha: 0 };
    const perHa = st.askPrice / Math.max(0.01, wp.areaHa);
    return {
      color: mix(0x2ecc71, 0xe74c3c, (perHa - 30000) / 70000),
      stripe: null,
      spacing: 0,
      stripeAlpha: 0,
    };
  }
  // warstwa upraw
  let s: FillStyle;
  switch (wp.landUse) {
    case 'forest':
      s = { color: PAL.forest, stripe: null, spacing: 0, stripeAlpha: 0 };
      break;
    case 'water':
      s = { color: PAL.water, stripe: null, spacing: 0, stripeAlpha: 0 };
      break;
    case 'built':
      s = { color: PAL.built, stripe: null, spacing: 0, stripeAlpha: 0 };
      break;
    case 'road':
      s = { color: PAL.road, stripe: null, spacing: 0, stripeAlpha: 0 };
      break;
    case 'meadow': {
      s = meadowStyle(st, month);
      break;
    }
    default: {
      const c = st.crop;
      if (c) {
        const ripe = cropColor(c.cropId);
        const col =
          c.stage <= 1
            ? mix(PAL.cultivated, PAL.seedling, c.stage * 0.6 + 0.2)
            : c.stage <= 3
              ? mix(PAL.seedling, PAL.green, (c.stage - 1) / 2)
              : mix(PAL.green, ripe, (c.stage - 3) / 2);
        s = {
          color: col,
          stripe: mix(col, 0x1d2a12, 0.35),
          spacing: c.stage <= 1 ? 1.5 : 2.5,
          stripeAlpha: c.stage <= 2 ? 0.7 : 0.35,
        };
      } else if (st.surface === 'ploughed')
        s = { color: PAL.ploughed, stripe: PAL.furrow, spacing: 1.2, stripeAlpha: 0.9 };
      else if (st.surface === 'cultivated')
        s = {
          color: PAL.cultivated,
          stripe: mix(PAL.cultivated, 0x000000, 0.2),
          spacing: 3,
          stripeAlpha: 0.6,
        };
      else s = { color: PAL.stubble, stripe: mix(PAL.stubble, 0x6b5a33, 0.5), spacing: 4, stripeAlpha: 0.45 };
    }
  }
  if (snow && (wp.landUse === 'arable' || wp.landUse === 'meadow')) {
    s.color = mix(s.color, PAL.snow, 0.75);
    if (s.stripe !== null) s.stripe = mix(s.stripe, PAL.snow, 0.6);
  }
  return s;
}

/** Kolor tła obszarów BDOT10k. */
export function areaColor(kind: string, month: number): number {
  const winter = month === 12 || month <= 2;
  switch (kind) {
    case 'forest':
      return winter ? 0x2c4a36 : 0x2a6332;
    case 'water':
      return 0x3a82c2;
    case 'meadow':
      return winter ? 0x7a8360 : 0x6a9c4a;
    case 'built':
      return 0x77736a;
    default:
      return winter ? 0x8a7f64 : 0x7d7a4e;
  }
}

const HAY = 0xd2c27a;

/** Łąka: wysokość trawy → kolor; pokos → prążki; wały → grube prążki; bele → kropki. */
function meadowStyle(st: ParcelState, month: number): FillStyle {
  const md = st.meadow;
  const winter = month <= 2 || month === 12;
  // kolor co 0,25 t/ha – płynny wzrost nie wymusza codziennego przerysowania wszystkich łąk
  const grass = Math.round((md?.grassTph ?? 1) * 4) / 4;
  let s: FillStyle = {
    color: mix(0xa9b56c, 0x3f7f35, Math.min(1, grass / 3.2)),
    stripe: grass > 1.5 ? 0x356b2c : null,
    spacing: 3,
    stripeAlpha: 0.25,
  };
  if (winter) s.color = mix(s.color, 0x8a8a5a, 0.5);
  const sw = md?.swath;
  if (sw) {
    const dry = Math.round(Math.max(0, Math.min(1, (0.78 - sw.moisture) / 0.56)) * 5) / 5;
    const swathCol = mix(0x7fa53e, HAY, dry);
    if (sw.stage === 'raked')
      s = { color: 0xa7b86b, stripe: swathCol, spacing: 6, stripeAlpha: 0.95, stripeWeight: 0.45 };
    else
      s = {
        color: mix(0x9fb35a, swathCol, 0.4),
        stripe: swathCol,
        spacing: sw.stage === 'tedded' ? 1.2 : 1.8,
        stripeAlpha: 0.85,
      };
  }
  const b = md?.bales;
  if (b) {
    const color =
      b.kind === 'round' && b.wrapped
        ? b.commodity === 'haylage'
          ? 0xf4f4ee
          : 0x2b2b2b
        : b.commodity === 'haylage'
          ? 0x8fae4c
          : 0xe3c45c;
    s = { ...s, bales: { kind: b.kind, color, count: b.count } };
  }
  return s;
}

/** pH → kolor: czerwony (kwaśna) → żółty → zielony (optimum) → niebieski (zasadowa). */
export function phColor(ph: number): number {
  if (ph < 5) return 0xc0392b;
  if (ph < 5.6) return mix(0xc0392b, 0xe6b422, (ph - 5) / 0.6);
  if (ph < 6.4) return mix(0xe6b422, 0x4f9a3a, (ph - 5.6) / 0.8);
  if (ph < 7.2) return 0x4f9a3a;
  return mix(0x4f9a3a, 0x3a78b5, Math.min(1, (ph - 7.2) / 0.4));
}
