import type { SoilClass } from '../core/content/schema';
import type { ParcelState } from '../core/state';
import type { WorldParcel } from '../core/world';

export type MapLayer = 'crops' | 'ownership' | 'soil' | 'work' | 'price';
export const LAYER_NAMES: Record<MapLayer, string> = {
  crops: 'Uprawy',
  ownership: 'Własność',
  soil: 'Gleba (szac.)',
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
  ground: 0x2b3324,
  stubble: 0xb8a06a,
  ploughed: 0x6b4a2b,
  furrow: 0x4a3119,
  cultivated: 0x8c6c44,
  seedling: 0x88a44c,
  green: 0x4f8f34,
  meadow: 0x77a855,
  forest: 0x2e5b2c,
  built: 0x8d8577,
  water: 0x4a7fb5,
  road: 0x9b9286,
  context: 0x3a4232,
  snow: 0xe9eef2,
  player: 0xf2c94c,
  forSale: 0x56a0e0,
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
    const c = st.owner === 'player' ? PAL.player : st.forSale ? PAL.forSale : PAL.npc;
    return { color: c, stripe: null, spacing: 0, stripeAlpha: 0 };
  }
  if (layer === 'soil') return { color: SOIL_COLORS[wp.soil], stripe: null, spacing: 0, stripeAlpha: 0 };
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
      const stage = st.crop?.stage ?? 2;
      s = { color: mix(0x9fbf6a, PAL.meadow, stage / 4), stripe: null, spacing: 0, stripeAlpha: 0 };
      if (month <= 2 || month === 12) s.color = mix(s.color, 0x8a8a5a, 0.5);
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
      return winter ? 0x2a4430 : 0x2c5a2b;
    case 'water':
      return 0x3f74a8;
    case 'meadow':
      return winter ? 0x6f7552 : 0x5e8a45;
    case 'built':
      return 0x5d5a50;
    default:
      return winter ? 0x7a6f58 : 0x6d6a45;
  }
}
