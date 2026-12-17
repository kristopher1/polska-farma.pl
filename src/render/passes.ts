import type { Pt, WorldParcel } from '../core/world';

/**
 * Pasy robocze wzdłuż dłuższego boku działki: linie równoległe do osi, przycięte do wielokąta.
 * Używane do „tekstury” pola (bruzdy, rzędy) i do trasy maszyny (jazda wahadłowa).
 */
export function axisOf(wp: WorldParcel): { u: Pt; v: Pt } {
  const a = (wp.longAxisDeg * Math.PI) / 180;
  return { u: [Math.cos(a), Math.sin(a)], v: [-Math.sin(a), Math.cos(a)] };
}

export function stripeSegments(wp: WorldParcel, spacing: number): [Pt, Pt][] {
  const { u, v } = axisOf(wp);
  const poly = wp.polygon;
  let vmin = Infinity,
    vmax = -Infinity;
  for (const p of poly) {
    const d = p[0] * v[0] + p[1] * v[1];
    if (d < vmin) vmin = d;
    if (d > vmax) vmax = d;
  }
  const out: [Pt, Pt][] = [];
  const n = Math.max(1, Math.floor((vmax - vmin) / spacing));
  const step = (vmax - vmin) / n;
  for (let k = 0; k < n; k++) {
    const off = vmin + step * (k + 0.5);
    const seg = clipLine(poly, u, v, off);
    if (seg) out.push(seg);
  }
  return out;
}

/** Przecięcie prostej {p: p·v = off} z wielokątem; zwraca najdłuższy odcinek wewnątrz. */
function clipLine(poly: Pt[], u: Pt, v: Pt, off: number): [Pt, Pt] | null {
  const ts: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!,
      b = poly[(i + 1) % poly.length]!;
    const da = a[0] * v[0] + a[1] * v[1] - off;
    const db = b[0] * v[0] + b[1] * v[1] - off;
    if (da < 0 !== db < 0) {
      const t = da / (da - db);
      const x = a[0] + (b[0] - a[0]) * t,
        y = a[1] + (b[1] - a[1]) * t;
      ts.push(x * u[0] + y * u[1]);
    }
  }
  if (ts.length < 2) return null;
  ts.sort((a, b) => a - b);
  let best: [number, number] | null = null;
  for (let i = 0; i + 1 < ts.length; i += 2) {
    if (!best || ts[i + 1]! - ts[i]! > best[1] - best[0]) best = [ts[i]!, ts[i + 1]!];
  }
  if (!best) return null;
  const P = (t: number): Pt => [u[0] * t + v[0] * off, u[1] * t + v[1] * off];
  return [P(best[0]), P(best[1])];
}

/** Trasa wahadłowa: kolejne pasy na zmianę tam i z powrotem. */
export function boustrophedon(segs: [Pt, Pt][]): [Pt, Pt][] {
  return segs.map((s, i) => (i % 2 === 0 ? s : [s[1], s[0]]));
}

export function lerp(a: Pt, b: Pt, t: number): Pt {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
