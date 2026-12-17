/** Geometria płaska w metrach (EPSG:2180 lub lokalne). Bez zależności – testowana w tests/geom.test.ts. */
export type P = [number, number];

/** Usuwa powtórzony ostatni punkt pierścienia. */
export function openRing(r: P[]): P[] {
  if (r.length > 1) {
    const a = r[0]!,
      b = r[r.length - 1]!;
    if (a[0] === b[0] && a[1] === b[1]) return r.slice(0, -1);
  }
  return r;
}

export function area(r: P[]): number {
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i]!,
      b = r[(i + 1) % r.length]!;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
}

export function centroid(r: P[]): P {
  let cx = 0,
    cy = 0,
    s = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i]!,
      b = r[(i + 1) % r.length]!;
    const f = a[0] * b[1] - b[0] * a[1];
    s += f;
    cx += (a[0] + b[0]) * f;
    cy += (a[1] + b[1]) * f;
  }
  if (Math.abs(s) < 1e-9) return r[0] ?? [0, 0];
  return [cx / (3 * s), cy / (3 * s)];
}

export function bbox(r: P[]): [number, number, number, number] {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const [x, y] of r) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

export function pointInPolygon(p: P, r: P[]): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]!,
      [xj, yj] = r[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

export function distPointSeg(p: P, a: P, b: P): { d: number; q: P } {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const q: P = [a[0] + t * dx, a[1] + t * dy];
  return { d: Math.hypot(p[0] - q[0], p[1] - q[1]), q };
}

/** Najbliższy punkt brzegu wielokąta (lub łamanej, gdy closed=false). */
export function nearestOnPath(p: P, r: P[], closed = true): { d: number; q: P } {
  let best = { d: Infinity, q: r[0]! as P };
  const n = closed ? r.length : r.length - 1;
  for (let i = 0; i < n; i++) {
    const res = distPointSeg(p, r[i]!, r[(i + 1) % r.length]!);
    if (res.d < best.d) best = res;
  }
  return best;
}

/** Upraszczanie Douglasa–Peuckera (dla pierścienia: punkty skrajne zachowane). */
export function simplify(pts: P[], tol: number): P[] {
  if (pts.length <= 4) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let md = 0,
      mi = -1;
    for (let k = i + 1; k < j; k++) {
      const d = distPointSeg(pts[k]!, pts[i]!, pts[j]!).d;
      if (d > md) {
        md = d;
        mi = k;
      }
    }
    if (md > tol && mi > 0) {
      keep[mi] = 1;
      stack.push([i, mi], [mi, j]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

export function simplifyRing(r: P[], tol: number): P[] {
  if (r.length <= 4) return r;
  // rozcinamy pierścień w najdalszym od startu punkcie, żeby DP działał na dwóch łamanych
  let far = 0,
    fd = 0;
  for (let i = 1; i < r.length; i++) {
    const d = Math.hypot(r[i]![0] - r[0]![0], r[i]![1] - r[0]![1]);
    if (d > fd) {
      fd = d;
      far = i;
    }
  }
  const a = simplify(r.slice(0, far + 1), tol);
  const b = simplify([...r.slice(far), r[0]!], tol);
  const out = [...a, ...b.slice(1, -1)];
  return out.length >= 3 ? out : r;
}

export function convexHull(pts: P[]): P[] {
  const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: P, a: P, b: P) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: P[] = [],
    up: P[] = [];
  for (const p of s) {
    while (lo.length >= 2 && cross(lo[lo.length - 2]!, lo[lo.length - 1]!, p) <= 0) lo.pop();
    lo.push(p);
  }
  for (const p of s.reverse()) {
    while (up.length >= 2 && cross(up[up.length - 2]!, up[up.length - 1]!, p) <= 0) up.pop();
    up.push(p);
  }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
}

/**
 * Minimalny prostokąt otaczający (obracane suwmiarki po otoczce).
 * Zwraca kąt dłuższego boku [stopnie, 0 = oś X] oraz długość i szerokość prostokąta.
 */
export function minAreaRect(r: P[]): { angleDeg: number; length: number; width: number } {
  const h = convexHull(r);
  let best = { area: Infinity, angle: 0, w: 0, l: 0 };
  for (let i = 0; i < h.length; i++) {
    const a = h[i]!,
      b = h[(i + 1) % h.length]!;
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const c = Math.cos(-ang),
      s = Math.sin(-ang);
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity;
    for (const [x, y] of h) {
      const rx = x * c - y * s,
        ry = x * s + y * c;
      if (rx < x0) x0 = rx;
      if (rx > x1) x1 = rx;
      if (ry < y0) y0 = ry;
      if (ry > y1) y1 = ry;
    }
    const w = x1 - x0,
      hh = y1 - y0;
    if (w * hh < best.area) best = { area: w * hh, angle: ang, w, l: hh };
  }
  let angle = best.angle,
    length = best.w,
    width = best.l;
  if (width > length) {
    [length, width] = [width, length];
    angle += Math.PI / 2;
  }
  let deg = (angle * 180) / Math.PI;
  deg = ((deg % 180) + 180) % 180; // kierunek osi (bez zwrotu)
  return { angleDeg: deg, length, width };
}
