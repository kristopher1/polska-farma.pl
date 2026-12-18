import type { Pt, World, WorldParcel } from './world';

/**
 * Plac siedliska: koniec działki z zabudową (pierwsza działka startowa), od strony budynku
 * gospodarstwa. Siatka budowy biegnie wzdłuż pasa – na polskich wąskich działkach budynki
 * stawia się jeden za drugim. Plac jest wycinany z pola: maszyny nie orzą podwórza.
 */
export interface Farmyard {
  parcelId: string;
  /** Narożnik siatki (komórka 0,0), wektor wzdłuż pasa (w głąb działki) i w poprzek. */
  origin: Pt;
  u: Pt;
  v: Pt;
  cellM: number;
  cols: number; // wzdłuż pasa
  rows: number; // w poprzek
  /** Czy komórka nadaje się pod budowę (index r * cols + c). */
  buildable: boolean[];
  /** Obrys placu (część działki) i jego powierzchnia. */
  polygon: Pt[];
  areaHa: number;
  /** Komórki zajęte przez budynek gospodarstwa z EGiB (dom i budynek startowy). */
  startFootprint: { c: number; r: number; w: number; h: number };
}

export const YARD_CELL_M = 2;
const YARD_EXTRA_M = 40; // zapas placu za budynkiem gospodarstwa
const YARD_MIN_M = 60;

const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];

export function polygonArea(poly: Pt[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!,
      q = poly[(i + 1) % poly.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
}

function polygonCentroid(poly: Pt[]): Pt {
  let a = 0,
    cx = 0,
    cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!,
      q = poly[(i + 1) % poly.length]!;
    const f = p[0] * q[1] - q[0] * p[1];
    a += f;
    cx += (p[0] + q[0]) * f;
    cy += (p[1] + q[1]) * f;
  }
  if (Math.abs(a) < 1e-9) return poly[0] ?? [0, 0];
  return [cx / (3 * a), cy / (3 * a)];
}

/** Przycięcie wielokąta półpłaszczyzną f(p) ≥ 0 (Sutherland–Hodgman). */
function clipHalf(poly: Pt[], f: (p: Pt) => number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!,
      b = poly[(i + 1) % poly.length]!;
    const fa = f(a),
      fb = f(b);
    if (fa >= 0) out.push(a);
    if (fa >= 0 !== fb >= 0) {
      const t = fa / (fa - fb);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

export function pointInPolygon(p: Pt, r: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]!,
      [xj, yj] = r[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Środek / narożnik komórki siatki w metrach świata. */
export function yardPoint(y: Farmyard, c: number, r: number): Pt {
  return [
    y.origin[0] + y.u[0] * c * y.cellM + y.v[0] * r * y.cellM,
    y.origin[1] + y.u[1] * c * y.cellM + y.v[1] * r * y.cellM,
  ];
}

/** Komórka siatki pod punktem świata (może wypaść poza siatkę). */
export function yardCellAt(y: Farmyard, p: Pt): { c: number; r: number } {
  const d: Pt = [p[0] - y.origin[0], p[1] - y.origin[1]];
  return { c: Math.floor(dot(d, y.u) / y.cellM), r: Math.floor(dot(d, y.v) / y.cellM) };
}

/** Prostokąt komórek jako wielokąt w świecie (do rysowania). */
export function yardRect(y: Farmyard, c: number, r: number, w: number, h: number): Pt[] {
  return [yardPoint(y, c, r), yardPoint(y, c + w, r), yardPoint(y, c + w, r + h), yardPoint(y, c, r + h)];
}

/**
 * Wyznacza plac siedliska i zwraca świat z polem pomniejszonym o plac.
 * Bez budynku gospodarstwa na działce startowej – świat bez zmian.
 */
export function withFarmyard(world: World): World {
  if (world.farmyard !== undefined) return world;
  const pid = world.startParcels[0];
  const parcel = world.parcels.find((p) => p.id === pid);
  if (!parcel || !pointInPolygon(world.farm.center, parcel.polygon)) return { ...world, farmyard: null };
  const a = (parcel.longAxisDeg * Math.PI) / 180;
  const u0: Pt = [Math.cos(a), Math.sin(a)];
  const v: Pt = [-Math.sin(a), Math.cos(a)];
  const ss = parcel.polygon.map((p) => dot(p, u0));
  const smin = Math.min(...ss),
    smax = Math.max(...ss);
  const sf = dot(world.farm.center, u0);
  // plac zaczyna się od końca działki bliższego budynkowi gospodarstwa
  const fromMin = sf - smin <= smax - sf;
  const u: Pt = fromMin ? u0 : [-u0[0], -u0[1]];
  const near = fromMin ? smin : smax;
  const along = (p: Pt) => (fromMin ? dot(p, u0) - near : near - dot(p, u0));
  const farmPts = world.farm.polygon.length ? world.farm.polygon : [world.farm.center];
  const farmFar = Math.max(...farmPts.map(along));
  const len = Math.min(
    (smax - smin) * 0.5,
    Math.max(YARD_MIN_M, Math.ceil((farmFar + YARD_EXTRA_M) / YARD_CELL_M) * YARD_CELL_M),
  );
  const yardPoly = clipHalf(parcel.polygon, (p) => len - along(p));
  const fieldPoly = clipHalf(parcel.polygon, (p) => along(p) - len);
  if (yardPoly.length < 3 || fieldPoly.length < 3) return { ...world, farmyard: null };
  const ts = yardPoly.map((p) => dot(p, v));
  const tmin = Math.min(...ts),
    tmax = Math.max(...ts);
  const cellM = YARD_CELL_M;
  const cols = Math.floor(len / cellM);
  const rows = Math.ceil((tmax - tmin) / cellM);
  // narożnik siatki: koniec działki (wzdłuż) i skrajna krawędź (w poprzek)
  const base: Pt = [u0[0] * near + v[0] * tmin, u0[1] * near + v[1] * tmin];
  const y: Farmyard = {
    parcelId: parcel.id,
    origin: base,
    u,
    v,
    cellM,
    cols,
    rows,
    buildable: [],
    polygon: yardPoly,
    areaHa: Math.round(polygonArea(yardPoly)) / 10000,
    startFootprint: { c: 0, r: 0, w: 0, h: 0 },
  };
  // komórka budowlana: wszystkie narożniki (lekko wsunięte) wewnątrz działki
  const e = 0.15;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const corners: [number, number][] = [
        [c + e, r + e],
        [c + 1 - e, r + e],
        [c + 1 - e, r + 1 - e],
        [c + e, r + 1 - e],
      ];
      y.buildable.push(corners.every(([cc, rr]) => pointInPolygon(yardPoint(y, cc, rr), parcel.polygon)));
    }
  // obrys budynku gospodarstwa w komórkach
  let c0 = Infinity,
    c1 = -Infinity,
    r0 = Infinity,
    r1 = -Infinity;
  for (const p of farmPts) {
    const d: Pt = [p[0] - base[0], p[1] - base[1]];
    const cu = dot(d, u) / cellM,
      rv = dot(d, v) / cellM;
    c0 = Math.min(c0, cu);
    c1 = Math.max(c1, cu);
    r0 = Math.min(r0, rv);
    r1 = Math.max(r1, rv);
  }
  if (farmPts.length === 1) {
    // brak obrysu budynku – zakładamy ok. 8 × 8 m wokół środka
    c0 -= 2;
    c1 += 2;
    r0 -= 2;
    r1 += 2;
  }
  const fc = Math.max(0, Math.floor(c0)),
    fr = Math.max(0, Math.floor(r0));
  y.startFootprint = {
    c: fc,
    r: fr,
    w: Math.min(cols, Math.ceil(c1)) - fc,
    h: Math.min(rows, Math.ceil(r1)) - fr,
  };
  // pole bez placu
  const fieldAreaM2 = polygonArea(fieldPoly);
  const fs = fieldPoly.map(along);
  const lengthM = Math.max(...fs) - Math.min(...fs);
  const field: WorldParcel = {
    ...parcel,
    polygon: fieldPoly,
    areaHa: Math.round(fieldAreaM2) / 10000,
    centroid: polygonCentroid(fieldPoly),
    lengthM: Math.round(lengthM * 10) / 10,
    widthM: Math.round((fieldAreaM2 / lengthM) * 10) / 10,
    registryAreaHa: parcel.areaHa,
    farmyardHa: y.areaHa,
    entry: along(parcel.entry) < len ? midCut(fieldPoly, along, len) : parcel.entry,
  };
  return { ...world, farmyard: y, parcels: world.parcels.map((p) => (p.id === pid ? field : p)) };
}

/** Środek linii cięcia plac/pole – nowy wjazd na pole od strony podwórza. */
function midCut(poly: Pt[], along: (p: Pt) => number, len: number): Pt {
  const pts = poly.filter((p) => Math.abs(along(p) - len) < 0.01);
  if (!pts.length) return poly[0]!;
  return [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
}
