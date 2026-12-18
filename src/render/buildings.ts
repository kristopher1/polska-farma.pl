import type { Graphics } from 'pixi.js';
import type { Pt } from '../core/world';
import { mix } from './colors';

/** Kierunek światła (z północnego zachodu, oś Y w dół) – do cieniowania połaci. */
const LIGHT: Pt = [-Math.SQRT1_2, -Math.SQRT1_2];
/** Przesunięcie cienia rzucanego (na SE), w metrach. */
export const SHADOW_DIR: Pt = [0.75, 0.9];

const shadeK = (c: number, k: number) => (k >= 0 ? mix(c, 0xffffff, k) : mix(c, 0x000000, -k));

/** Jasność połaci o normalnej n (w rzucie): strona od słońca jaśniejsza, druga ciemniejsza. */
function faceShade(c: number, n: Pt): number {
  const d = n[0] * LIGHT[0] + n[1] * LIGHT[1];
  return shadeK(c, d * 0.3 - 0.03);
}

export interface Obb {
  c: Pt;
  /** Oś dłuższa (wersor) i połowa długości. */
  u: Pt;
  hl: number;
  /** Oś krótsza (wersor) i połowa szerokości. */
  v: Pt;
  hw: number;
}

function polyArea(p: Pt[]): number {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j]![0] + p[i]![0]) * (p[j]![1] - p[i]![1]);
  return Math.abs(a / 2);
}

/** Najmniejszy prostokąt opisany na obrysie (kierunki krawędzi obrysu) – oś kalenicy i proporcje budynku. */
export function obb(poly: Pt[]): Obb & { fill: number } {
  let best: (Obb & { area: number }) | null = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!,
      b = poly[(i + 1) % poly.length]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const ex: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const ey: Pt = [-ex[1], ex[0]];
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity;
    for (const p of poly) {
      const x = p[0] * ex[0] + p[1] * ex[1],
        y = p[0] * ey[0] + p[1] * ey[1];
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    const area = (x1 - x0) * (y1 - y0);
    if (best && area >= best.area) continue;
    const cx = (x0 + x1) / 2,
      cy = (y0 + y1) / 2;
    const c: Pt = [ex[0] * cx + ey[0] * cy, ex[1] * cx + ey[1] * cy];
    const lx = (x1 - x0) / 2,
      ly = (y1 - y0) / 2;
    best =
      lx >= ly
        ? { c, u: ex, hl: lx, v: ey, hw: ly, area }
        : { c, u: ey, hl: ly, v: [-ex[0], -ex[1]], hw: lx, area };
  }
  const o = best ?? { c: poly[0] ?? [0, 0], u: [1, 0] as Pt, hl: 0, v: [0, 1] as Pt, hw: 0, area: 1 };
  return { ...o, fill: o.area > 0 ? polyArea(poly) / o.area : 0 };
}

const at = (o: Obb, a: number, b: number): Pt => [
  o.c[0] + o.u[0] * a + o.v[0] * b,
  o.c[1] + o.u[1] * a + o.v[1] * b,
];
const flat = (pts: Pt[]) => pts.flatMap((p) => [p[0], p[1]]);

export type RoofKind = 'hip' | 'gable' | 'flat' | 'shed';

export interface RoofOpts {
  /** Rozmiar piksela w metrach (grubość linii niezależna od zoomu). */
  px: number;
  /** Szczegóły (kominy, świetliki, krawędzie) – tylko przy przybliżeniu. */
  detail: boolean;
  chimney?: boolean;
  outline?: number;
  alpha?: number;
}

/** Cień rzucony budynku: obrys przesunięty na SE, proporcjonalnie do wysokości. */
export function drawShadow(g: Graphics, poly: Pt[], height: number): void {
  const k = Math.max(0.6, height * 0.35);
  g.poly(flat(poly.map((p) => [p[0] + SHADOW_DIR[0] * k, p[1] + SHADOW_DIR[1] * k] as Pt)));
}

/**
 * Dach w rzucie z góry dopasowany do obrysu:
 * czterospadowy (domy), dwuspadowy (gospodarcze), płaski (obrysy nieregularne / hale).
 */
export function drawRoof(g: Graphics, poly: Pt[], color: number, kind: RoofKind, opts: RoofOpts): void {
  const o = obb(poly);
  const { px, detail } = opts;
  const alpha = opts.alpha ?? 1;
  const edge = opts.outline ?? shadeK(color, -0.55);
  const lw = Math.max(0.12, 0.7 * px);
  // obrys nieregularny (L, T, …) – kalenica by nie pasowała: dach płaski z attyką
  if (o.hw < 0.8) kind = 'flat';
  // obrys nieregularny (L, T, krzyż): dach wielospadowy po obrysie zamiast prostokątnej kalenicy
  if (o.fill < 0.8 && kind !== 'flat') {
    hipAlongOutline(g, poly, color, lw, edge, alpha, detail);
    return;
  }
  if (kind === 'flat') {
    g.poly(flat(poly)).fill({ color, alpha }).stroke({ width: lw, color: edge, alpha });
    if (detail && o.hw > 1.5) {
      // attyka: jasna wewnętrzna krawędź + świetlik / centrala na dachu
      g.poly(flat(poly)).stroke({
        width: Math.max(0.3, 1.6 * px),
        color: shadeK(color, 0.22),
        alpha: 0.7 * alpha,
        alignment: 1,
      });
      const s = Math.min(o.hw, o.hl) * 0.35;
      g.poly(flat([at(o, -s, -s * 0.6), at(o, s, -s * 0.6), at(o, s, s * 0.6), at(o, -s, s * 0.6)])).fill({
        color: shadeK(color, -0.12),
        alpha,
      });
    }
    return;
  }
  const L = o.hl,
    W = o.hw;
  const nV: Pt = o.v,
    nVm: Pt = [-o.v[0], -o.v[1]],
    nU: Pt = o.u,
    nUm: Pt = [-o.u[0], -o.u[1]];
  if (kind === 'shed') {
    g.poly(flat([at(o, -L, -W), at(o, L, -W), at(o, L, W), at(o, -L, W)])).fill({
      color: faceShade(color, nV),
      alpha,
    });
  } else if (kind === 'gable') {
    g.poly(flat([at(o, -L, 0), at(o, L, 0), at(o, L, W), at(o, -L, W)])).fill({
      color: faceShade(color, nV),
      alpha,
    });
    g.poly(flat([at(o, -L, 0), at(o, L, 0), at(o, L, -W), at(o, -L, -W)])).fill({
      color: faceShade(color, nVm),
      alpha,
    });
  } else {
    const r = Math.max(0, L - W); // kalenica krótsza o szerokość – połacie trójkątne na szczytach
    g.poly(flat([at(o, -r, 0), at(o, r, 0), at(o, L, W), at(o, -L, W)])).fill({
      color: faceShade(color, nV),
      alpha,
    });
    g.poly(flat([at(o, -r, 0), at(o, r, 0), at(o, L, -W), at(o, -L, -W)])).fill({
      color: faceShade(color, nVm),
      alpha,
    });
    g.poly(flat([at(o, r, 0), at(o, L, W), at(o, L, -W)])).fill({ color: faceShade(color, nU), alpha });
    g.poly(flat([at(o, -r, 0), at(o, -L, W), at(o, -L, -W)])).fill({ color: faceShade(color, nUm), alpha });
    if (detail) {
      // narożne krawędzie połaci
      for (const [a, b] of [
        [at(o, r, 0), at(o, L, W)],
        [at(o, r, 0), at(o, L, -W)],
        [at(o, -r, 0), at(o, -L, W)],
        [at(o, -r, 0), at(o, -L, -W)],
      ] as [Pt, Pt][])
        g.moveTo(a[0], a[1]).lineTo(b[0], b[1]);
      g.stroke({ width: lw, color: shadeK(color, 0.3), alpha: 0.55 * alpha });
    }
  }
  // kalenica: jasna linia
  if (kind !== 'shed') {
    const r = kind === 'hip' ? Math.max(0, L - W) : L;
    const a = at(o, -r, 0),
      b = at(o, r, 0);
    g.moveTo(a[0], a[1])
      .lineTo(b[0], b[1])
      .stroke({ width: Math.max(0.15, 1.1 * px), color: shadeK(color, 0.35), alpha: 0.8 * alpha });
  }
  if (detail && kind === 'gable' && L > 4) {
    // blacha trapezowa / dachówka: delikatne prążki w poprzek
    const step = Math.max(0.9, 3 * px);
    for (let x = -L + step; x < L; x += step) {
      const a = at(o, x, -W),
        b = at(o, x, W);
      g.moveTo(a[0], a[1]).lineTo(b[0], b[1]);
    }
    g.stroke({ width: Math.max(0.05, 0.4 * px), color: 0x000000, alpha: 0.12 * alpha });
  }
  g.poly(flat([at(o, -L, -W), at(o, L, -W), at(o, L, W), at(o, -L, W)])).stroke({
    width: lw,
    color: edge,
    alpha,
  });
  if (detail && opts.chimney && L > 2.5) {
    const ch = at(o, L * 0.35, W * 0.4);
    const s = 0.35;
    g.rect(ch[0] - s, ch[1] - s, 2 * s, 2 * s)
      .fill({ color: 0x6b4a3a, alpha })
      .stroke({ width: Math.max(0.08, 0.5 * px), color: 0x2a1c14, alpha });
    g.rect(ch[0] - s * 0.45, ch[1] - s * 0.45, s * 0.9, s * 0.9).fill({ color: 0x1a1210, alpha });
  }
}

/**
 * Dach wielospadowy dla dowolnego obrysu: obrys zwężony do środka (offset z ucięciem ostrych narożników),
 * połać między każdą krawędzią a jej odpowiednikiem w środku, cieniowana według kierunku krawędzi.
 */
function hipAlongOutline(
  g: Graphics,
  poly: Pt[],
  color: number,
  lw: number,
  edge: number,
  alpha: number,
  detail: boolean,
): void {
  const n = poly.length;
  let area2 = 0,
    perim = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    area2 += poly[j]![0] * poly[i]![1] - poly[i]![0] * poly[j]![1];
    perim += Math.hypot(poly[i]![0] - poly[j]![0], poly[i]![1] - poly[j]![1]);
  }
  const sign = area2 > 0 ? 1 : -1; // kierunek obiegu → normalna do wnętrza
  const d = Math.min(4, (Math.abs(area2) / 2 / Math.max(1e-6, perim)) * 0.95);
  const inward = (a: Pt, b: Pt): Pt => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(-(b[1] - a[1]) / l) * sign, ((b[0] - a[0]) / l) * sign];
  };
  const inner: Pt[] = poly.map((p, i) => {
    const prev = poly[(i - 1 + n) % n]!,
      next = poly[(i + 1) % n]!;
    const n1 = inward(prev, p),
      n2 = inward(p, next);
    const dot = n1[0] * n2[0] + n1[1] * n2[1];
    const k = Math.min(3, 1 / Math.max(0.15, (1 + dot) / 2)); // długość miter, ucięta
    const mx = (n1[0] + n2[0]) / 2,
      my = (n1[1] + n2[1]) / 2;
    const ml = Math.hypot(mx, my) || 1;
    return [p[0] + (mx / ml) * d * Math.sqrt(k), p[1] + (my / ml) * d * Math.sqrt(k)];
  });
  for (let i = 0; i < n; i++) {
    const a = poly[i]!,
      b = poly[(i + 1) % n]!;
    const nin = inward(a, b);
    g.poly(flat([a, b, inner[(i + 1) % n]!, inner[i]!])).fill({
      color: faceShade(color, [-nin[0], -nin[1]]),
      alpha,
    });
  }
  g.poly(flat(inner)).fill({ color: shadeK(color, 0.04), alpha });
  if (detail) {
    for (let i = 0; i < n; i++) g.moveTo(poly[i]![0], poly[i]![1]).lineTo(inner[i]![0], inner[i]![1]);
    g.stroke({ width: lw, color: shadeK(color, 0.3), alpha: 0.5 * alpha });
  }
  g.poly(flat(inner)).stroke({
    width: Math.max(0.12, lw * 1.4),
    color: shadeK(color, 0.35),
    alpha: 0.7 * alpha,
  });
  g.poly(flat(poly)).stroke({ width: lw, color: edge, alpha });
}

/** Silos / okrągły zbiornik: stożkowy dach z pierścieniami i jasną stroną od słońca. */
export function drawSilo(
  g: Graphics,
  c: Pt,
  rad: number,
  color: number,
  roof: number,
  px: number,
  alpha = 1,
): void {
  g.circle(c[0], c[1], rad).fill({ color: shadeK(color, -0.15), alpha });
  g.circle(c[0], c[1], rad * 0.9).fill({ color: roof, alpha });
  // blik od słońca (NW) i cień (SE) na stożku
  g.circle(c[0] - rad * 0.22, c[1] - rad * 0.22, rad * 0.55).fill({
    color: shadeK(roof, 0.25),
    alpha: 0.55 * alpha,
  });
  for (const k of [0.75, 0.55, 0.35])
    g.circle(c[0], c[1], rad * k).stroke({
      width: Math.max(0.05, 0.5 * px),
      color: shadeK(roof, -0.3),
      alpha: 0.5 * alpha,
    });
  g.circle(c[0], c[1], rad * 0.12).fill({ color: shadeK(roof, -0.35), alpha });
  g.circle(c[0], c[1], rad).stroke({ width: Math.max(0.1, 0.7 * px), color: shadeK(color, -0.55), alpha });
}

/** Zbiornik poziomy (paliwo): walec z blikiem wzdłuż osi. */
export function drawTank(g: Graphics, poly: Pt[], color: number, px: number, alpha = 1): void {
  const o = obb(poly);
  const L = o.hl * 0.92,
    W = o.hw * 0.8;
  const pts: Pt[] = [];
  // zaokrąglone dennice
  for (let i = 0; i <= 8; i++) {
    const t = -Math.PI / 2 + (Math.PI * i) / 8;
    pts.push(at(o, L - W * 0.4 + Math.cos(t) * W * 0.4, Math.sin(t) * W));
  }
  for (let i = 0; i <= 8; i++) {
    const t = Math.PI / 2 + (Math.PI * i) / 8;
    pts.push(at(o, -L + W * 0.4 + Math.cos(t) * W * 0.4, Math.sin(t) * W));
  }
  g.poly(flat(pts))
    .fill({ color, alpha })
    .stroke({ width: Math.max(0.1, 0.7 * px), color: shadeK(color, -0.5), alpha });
  g.poly(
    flat([
      at(o, -L + W * 0.3, -W * 0.55),
      at(o, L - W * 0.3, -W * 0.55),
      at(o, L - W * 0.3, -W * 0.2),
      at(o, -L + W * 0.3, -W * 0.2),
    ]),
  ).fill({ color: shadeK(color, 0.35), alpha: 0.6 * alpha });
  g.poly(
    flat([
      at(o, -L + W * 0.3, W * 0.45),
      at(o, L - W * 0.3, W * 0.45),
      at(o, L - W * 0.3, W * 0.85),
      at(o, -L + W * 0.3, W * 0.85),
    ]),
  ).fill({ color: shadeK(color, -0.25), alpha: 0.6 * alpha });
}

/** Płyta obornikowa: betonowe ściany z trzech stron, w środku pryzma. */
export function drawPad(g: Graphics, poly: Pt[], px: number, alpha = 1): void {
  const o = obb(poly);
  const L = o.hl,
    W = o.hw;
  g.poly(flat(poly))
    .fill({ color: 0xa9a59c, alpha })
    .stroke({ width: Math.max(0.1, 0.7 * px), color: 0x55524c, alpha });
  g.poly(
    flat([at(o, -L + 0.4, -W + 0.4), at(o, L, -W + 0.4), at(o, L, W - 0.4), at(o, -L + 0.4, W - 0.4)]),
  ).fill({
    color: 0x5a4330,
    alpha,
  });
  g.ellipse(o.c[0], o.c[1], Math.max(0.5, L * 0.55), Math.max(0.4, W * 0.45)).fill({
    color: 0x6e5238,
    alpha,
  });
}

/** Kolor dachu budynku z mapy (BDOT): domy – dachówka/blacha w kilku odcieniach, gospodarcze – blacha. */
export function mapRoofColor(kind: string, h: number): { color: number; roof: RoofKind; height: number } {
  const pick = <T>(a: T[]) => a[h % a.length]!;
  if (kind === 'm')
    return {
      color: pick([0xa4492f, 0x8e3b2a, 0x5b3a2e, 0x3d4249, 0x6a2f28, 0xb0603a]),
      roof: 'hip',
      height: 7,
    };
  if (kind === 'g')
    return { color: pick([0x8c9096, 0x6f7f72, 0x9a4e3a, 0x7a6a5a, 0xa4a8ac]), roof: 'gable', height: 4.5 };
  // b – rodzaj nieznany (EGiB bez atrybutu): na wsi to głównie domy i budynki przy domach
  if (kind === 'b')
    return h % 5 < 3
      ? { color: pick([0xa4492f, 0x8e3b2a, 0x5b3a2e, 0x3d4249, 0xb0603a]), roof: 'hip', height: 7 }
      : { color: pick([0x8c9096, 0x9a4e3a, 0x7a6a5a]), roof: 'gable', height: 4.5 };
  // przemysłowe, usługowe, biurowe, transportowe – hale z płaskim dachem
  if (kind === 'i' || kind === 's' || kind === 'p' || kind === 't' || kind === 'h')
    return { color: pick([0x7d8288, 0x5f656c, 0x9aa0a6]), roof: 'flat', height: 6 };
  return { color: pick([0x8a7f72, 0x707780]), roof: 'gable', height: 5 };
}
