/**
 * Import danych przestrzennych → public/worlds/<obreb>.json
 *
 * Źródła (tryb offline, pliki lokalne):
 *  - startFiles/start_dworzyska.geojson   – działki startowe + punkt budynku (wymagane)
 *  - geodata/raw/uldk_*.jsonl             – działki obrębu z ULDK (id + WKT, EPSG:2180)
 *  - geodata/raw/obreb.txt                – granica obrębu z ULDK (GetRegionById)
 *  - startFiles/ms_budynki*.gml           – budynki z WFS EGiB (osie „N E”!)
 *  - startFiles/ms_dzialki*.gml           – działki sąsiednich obrębów (tło)
 *  - geodata/bdot10k/xml/*.xml            – BDOT10k: drogi, lasy, wody, rowy, pokrycie terenu (osie „E N”)
 * Gdy brak działek z ULDK – generowane są pasy tymczasowe (synthetic: true).
 *
 * Uruchomienie: npm run geo:import
 */
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type {
  ContextParcel,
  LandUse,
  Pt,
  World,
  WorldArea,
  WorldBuilding,
  WorldParcel,
  WorldRoad,
} from '../../src/core/world';
import { SOIL_CLASSES, type SoilClass } from '../../src/core/content/schema';
import { hashString } from '../../src/core/rng';
import {
  area,
  bbox,
  centroid,
  minAreaRect,
  nearestOnPath,
  pointInPolygon,
  simplify,
  simplifyRing,
  type P,
} from './geom';
import { parseGml, parseWktPolygons } from './parsers';
import { buildRoadGraph } from './graph';
import { nearestAccess, routeTo, shortestTree, type RoadAccess } from '../../src/core/roads';

const ROOT = join(import.meta.dirname, '..', '..');
const OBREB_ID = '060604_5.0002';
const OBREB_NAME = 'Dworzyska';
const BUFFER_M = 300;
const START_BUILDING_ID = '060604_5.0002.2_BUD';
const SIMPLIFY_TOL = 0.2; // pasy mają 6 m szerokości – większa tolerancja zniekształca kształt
/** Obręby dołączone do świata jako grywalne (działki z WFS EGiB w startFiles/ms_dzialki*.gml). */
const EXTRA_OBREBY = [
  { id: '060605_2.0009', name: 'Latyczów', src: 'gml' },
  // Wólka Orłowska: gmina Izbica nie jest w usłudze zbiorczej WFS – działki z ULDK (fetch-uldk.ts)
  { id: '060604_5.0022', name: 'Wólka Orłowska', src: 'uldk' },
  { id: '060605_2.0012', name: 'Małochwiej Mały', src: 'gml' },
  { id: '060605_2.0011', name: 'Małochwiej Duży', src: 'gml' },
  { id: '060604_5.0008', name: 'Orłów Drewniany', src: 'gml' },
  { id: '060604_5.0011', name: 'Orłów Murowany Kolonia', src: 'gml' },
  { id: '060604_5.0010', name: 'Orłów Murowany', src: 'gml' },
  { id: '060604_5.0019', name: 'Topola', src: 'gml' },
];

const log = (...a: unknown[]) => console.log('[import-geo]', ...a);
const r1 = (v: number) => Math.round(v * 10) / 10;

interface RawParcel {
  id: string;
  ring: P[];
  synthetic: boolean;
}

// ── 1. działki startowe ──
const startGeo = JSON.parse(readFileSync(join(ROOT, 'startFiles/start_dworzyska.geojson'), 'utf8')) as {
  features: { properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } }[];
};
const startParcels: RawParcel[] = [];
let farmPoint: P | null = null;
for (const f of startGeo.features) {
  if (f.geometry.type === 'Polygon') {
    const ring = (f.geometry.coordinates as P[][])[0]!.slice(0, -1);
    startParcels.push({ id: String(f.properties.id), ring, synthetic: false });
  } else if (f.geometry.type === 'Point') farmPoint = f.geometry.coordinates as P;
}
if (!farmPoint) throw new Error('Brak punktu budynku startowego w start_dworzyska.geojson');
const startIds = startParcels.map((p) => p.id);

// ── 2. działki obrębu z ULDK ──
const rawDir = join(ROOT, 'geodata/raw');
const parcels = new Map<string, RawParcel>();
const context: RawParcel[] = [];
const extraRings: P[] = [];
const extraCount: Record<string, number> = {};
if (existsSync(rawDir)) {
  for (const f of readdirSync(rawDir).filter((n) => /^uldk_.*\.jsonl$/.test(n))) {
    for (const line of readFileSync(join(rawDir, f), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      const r = JSON.parse(line) as { id: string; wkt: string };
      const rings = parseWktPolygons(r.wkt).sort((a, b) => area(b) - area(a));
      if (!rings[0]) continue;
      const rp = { id: r.id, ring: rings[0], synthetic: false };
      const ob = EXTRA_OBREBY.find((o) => r.id.startsWith(o.id + '.'));
      if (r.id.startsWith(OBREB_ID + '.')) parcels.set(r.id, rp);
      else if (ob && !parcels.has(r.id) && area(rings[0]) >= 20) {
        parcels.set(r.id, rp);
        extraRings.push(...rings[0]);
        extraCount[ob.id] = (extraCount[ob.id] ?? 0) + 1;
      } else context.push(rp);
    }
  }
}
for (const p of startParcels) parcels.set(p.id, p); // geometria startowa ma pierwszeństwo

// ── 2b. dołączone obręby (np. Latyczów) z GML EGiB ──
for (const f of readdirSync(join(ROOT, 'startFiles')).filter((n) => /^ms_dzialki.*\.gml$/.test(n))) {
  for (const ft of parseGml(readFileSync(join(ROOT, 'startFiles', f), 'utf8'), {
    member: /<wfs:member>/,
    swapAxes: true,
  })) {
    const id = ft.props.ID_DZIALKI ?? ft.id;
    const ob = EXTRA_OBREBY.find((o) => id.startsWith(o.id + '.'));
    if (!ob || parcels.has(id) || !ft.rings[0]) continue;
    const ring = [...ft.rings].sort((a, b) => area(b) - area(a))[0]!;
    if (area(ring) < 20) continue; // drobne skrawki
    parcels.set(id, { id, ring, synthetic: false });
    extraRings.push(...ring);
    extraCount[ob.id] = (extraCount[ob.id] ?? 0) + 1;
  }
}
for (const o of EXTRA_OBREBY) log(`obręb ${o.name} (${o.id}): ${extraCount[o.id] ?? 0} działek z EGiB`);
const haveReal = parcels.size > startParcels.length;
log(`działki obrębu: ${parcels.size} (${haveReal ? 'ULDK' : 'brak danych ULDK – pasy tymczasowe'})`);

// ── 3. granica obrębu i układ lokalny ──
let boundary: P[] | null = null;
const obrebFile = join(rawDir, 'obreb.txt');
if (existsSync(obrebFile)) {
  const line = readFileSync(obrebFile, 'utf8')
    .split('\n')
    .find((l) => l.includes('POLYGON'));
  if (line) boundary = parseWktPolygons(line.slice(line.indexOf('SRID')))[0] ?? null;
}

if (!haveReal) {
  for (const p of generateSyntheticStrips(startParcels)) parcels.set(p.id, p);
}
const all = [...parcels.values()];
// układ lokalny liczony od obrębu głównego – dołączenie obrębów nie przesuwa współrzędnych
const extent = bbox(
  boundary ??
    all.filter((p) => p.id.startsWith(OBREB_ID + '.') || startIds.includes(p.id)).flatMap((p) => p.ring),
);
const fullExtent = bbox([...(boundary ?? all.flatMap((p) => p.ring)), ...extraRings]);
const E0 = Math.round((extent[0] + extent[2]) / 2);
const N0 = Math.round((extent[1] + extent[3]) / 2);
/** EPSG:2180 (E, N) → lokalne metry (x = wschód, y = południe). */
const toLocal = ([e, n]: P): Pt => [r1(e - E0), r1(-(n - N0))];
const bufBox: [number, number, number, number] = [
  fullExtent[0] - BUFFER_M,
  fullExtent[1] - BUFFER_M,
  fullExtent[2] + BUFFER_M,
  fullExtent[3] + BUFFER_M,
];

/** Granica dołączonego obrębu, jeśli pobrano ją z ULDK (geodata/raw/obreb_<id>.txt). */
function extraBoundary(id: string): Pt[] | null {
  const f = join(rawDir, `obreb_${id}.txt`);
  if (!existsSync(f)) return null;
  const line = readFileSync(f, 'utf8')
    .split('\n')
    .find((l) => l.includes('POLYGON'));
  const ring = line ? parseWktPolygons(line.slice(line.indexOf('SRID')))[0] : null;
  return ring ? simplifyRing(ring, 0.5).map(toLocal) : null;
}

// ── 4. budynki EGiB ──
const buildings: WorldBuilding[] = [];
const seenB = new Set<string>();
for (const f of readdirSync(join(ROOT, 'startFiles')).filter((n) => /^ms_budynki.*\.gml$/.test(n))) {
  const feats = parseGml(readFileSync(join(ROOT, 'startFiles', f), 'utf8'), {
    member: /<wfs:member>/,
    swapAxes: true,
    bbox: bufBox,
  });
  for (const ft of feats) {
    const id = ft.props.ID_BUDYNKU ?? ft.id;
    if (seenB.has(id) || !ft.rings[0]) continue;
    seenB.add(id);
    buildings.push({ id, polygon: ft.rings[0].map(toLocal), kind: ft.props.RODZAJ || 'b' });
  }
}
let farmBuilding = buildings.find((b) => b.id === START_BUILDING_ID);
if (!farmBuilding) {
  // brak obrysu w EGiB → domyślna stodoła 12 × 10 m w punkcie startowym
  const [x, y] = toLocal(farmPoint);
  farmBuilding = {
    id: 'start-barn',
    kind: 'g',
    polygon: [
      [x - 6, y - 5],
      [x + 6, y - 5],
      [x + 6, y + 5],
      [x - 6, y + 5],
    ],
  };
  buildings.push(farmBuilding);
  log('UWAGA: brak obrysu budynku startowego w EGiB – użyto domyślnej stodoły.');
}
log(`budynki: ${buildings.length}`);

// ── 5. BDOT10k: drogi, rowy, lasy, wody, pokrycie terenu ──
const bdotDir = join(ROOT, 'geodata/bdot10k/xml');
const bdot = (layer: string) => {
  if (!existsSync(bdotDir)) return [];
  const f = readdirSync(bdotDir).find((n) => n.includes(`OT_${layer}`));
  if (!f) return [];
  return parseGml(readFileSync(join(bdotDir, f), 'utf8'), {
    member: /<gml:featureMember>/,
    swapAxes: false,
    bbox: bufBox,
  });
};
const roads: WorldRoad[] = bdot('SKDR_L').map((f) => ({
  cls: `${f.props.kategoriaZarzadzania ?? 'wewnętrzna'}|${f.props.materialNawierzchni === 'grunt naturalny' ? 'gruntowa' : 'utwardzona'}`,
  points: simplify(f.rings[0]!, 0.5).map(toLocal),
}));
const waterways: Pt[][] = [...bdot('SWRM_L'), ...bdot('SWRS_L')].map((f) =>
  simplify(f.rings[0]!, 0.5).map(toLocal),
);
const areasRaw: { kind: WorldArea['kind']; ring: P[] }[] = [
  ...bdot('PTLZ_A').map((f) => ({ kind: 'forest' as const, ring: f.rings[0]! })),
  ...bdot('PTWP_A').map((f) => ({ kind: 'water' as const, ring: f.rings[0]! })),
  ...bdot('PTTR_A').map((f) => ({
    kind: (f.props.rodzaj === 'roślinność trawiasta' ? 'meadow' : 'arable') as WorldArea['kind'],
    ring: f.rings[0]!,
  })),
  ...bdot('PTZB_A').map((f) => ({ kind: 'built' as const, ring: f.rings[0]! })),
];
const areas: WorldArea[] = areasRaw.map((a) => ({
  kind: a.kind,
  polygon: simplifyRing(a.ring, 0.5).map(toLocal),
}));
log(`BDOT10k: drogi ${roads.length}, cieki/rowy ${waterways.length}, obszary ${areas.length}`);

// ── 6. atrybuty działek ──
const farmCenter = centroid(farmBuilding.polygon);
const areaBoxes = areasRaw.map((a) => ({ ...a, box: bbox(a.ring) }));
const roadLines = bdot('SKDR_L').map((f) => ({ pts: f.rings[0]!, box: bbox(f.rings[0]!) }));

function samplePoints(ring: P[], rect: { angleDeg: number }): P[] {
  // punkty wewnątrz działki wzdłuż osi: 9 prób na linii środkowej
  const c = centroid(ring);
  const a = (rect.angleDeg * Math.PI) / 180;
  const pts: P[] = [];
  for (let k = -4; k <= 4; k++) {
    for (let step = 1; step <= 40; step++) {
      const t = (k / 4) * (step / 40) * 200;
      const p: P = [c[0] + Math.cos(a) * t, c[1] + Math.sin(a) * t];
      if (pointInPolygon(p, ring)) {
        pts.push(p);
        break;
      }
    }
  }
  return pts.length ? pts : [c];
}

function classify(ring: P[], rect: { angleDeg: number; width: number; length: number }): LandUse {
  const pts = samplePoints(ring, rect);
  const votes = new Map<LandUse, number>();
  for (const p of pts) {
    let use: LandUse = 'arable';
    let best = -1;
    const prio: Record<WorldArea['kind'], number> = { water: 5, forest: 4, built: 3, meadow: 2, arable: 1 };
    for (const a of areaBoxes) {
      if (p[0] < a.box[0] || p[0] > a.box[2] || p[1] < a.box[1] || p[1] > a.box[3]) continue;
      if (prio[a.kind] > best && pointInPolygon(p, a.ring)) {
        best = prio[a.kind];
        use = a.kind;
      }
    }
    votes.set(use, (votes.get(use) ?? 0) + 1);
  }
  // działka-droga: wąska, długa i niemal w całości pod linią drogi BDOT10k
  if (rect.width < 12 && rect.length > 4 * rect.width) {
    let near = 0;
    for (const p of pts) {
      if (
        roadLines.some(
          (r) =>
            p[0] > r.box[0] - 8 &&
            p[0] < r.box[2] + 8 &&
            p[1] > r.box[1] - 8 &&
            p[1] < r.box[3] + 8 &&
            nearestOnPath(p, r.pts, false).d < Math.max(4, rect.width),
        )
      )
        near++;
    }
    if (near >= pts.length * 0.7) return 'road';
  }
  return [...votes.entries()].sort((a, b) => b[1] - a[1])[0]![0];
}

/** Klasa gleby – SZACUNKOWA (EGiB w usłudze zbiorczej nie podaje klasoużytków). Szum przestrzenny + id działki. */
function estimateSoil(id: string, c: P): SoilClass {
  const x = c[0] / 700,
    y = c[1] / 700;
  const n =
    0.5 +
    0.25 * Math.sin(x * 1.7 + 0.3) * Math.cos(y * 1.3 - 0.7) +
    0.15 * Math.sin(x * 3.1 + y * 2.3) +
    ((hashString(id) % 1000) / 1000 - 0.5) * 0.25;
  // ciągi lessowe Krasnystawu: przewaga klas II–IIIb
  const cuts = [0.12, 0.24, 0.45, 0.62, 0.76, 0.87, 0.94];
  let i = 0;
  while (i < cuts.length && n > cuts[i]!) i++;
  return SOIL_CLASSES[i]!;
}

const worldParcels: WorldParcel[] = [];
for (const p of all) {
  const ring = p.ring;
  const a = area(ring);
  const rect = minAreaRect(ring);
  const lengthM = rect.length;
  const c = centroid(ring);
  const near = nearestOnPath(toLocalRaw(farmPoint), ring.map(toLocalRaw));
  const landUse: LandUse = startIds.includes(p.id) ? 'arable' : classify(ring, rect);
  const ob = EXTRA_OBREBY.find((o) => p.id.startsWith(o.id + '.'));
  worldParcels.push({
    id: p.id,
    // numer działki jest unikalny tylko w obrębie – w dołączonych dopisujemy nazwę obrębu
    nr: ob ? `${p.id.split('.').pop()!} (${ob.name})` : p.id.split('.').pop()!,
    ...(ob ? { obreb: ob.id } : {}),
    areaHa: Math.round((a / 10000) * 10000) / 10000,
    polygon: simplifyRing(ring, SIMPLIFY_TOL).map(toLocal),
    centroid: toLocal(c),
    // oś na ekranie: y w dół, więc kąt odbijamy
    longAxisDeg: r1((180 - rect.angleDeg) % 180),
    lengthM: r1(lengthM),
    widthM: r1(a / Math.max(1, lengthM)),
    landUse,
    soil: estimateSoil(p.id, c),
    soilSource: 'estimated',
    synthetic: p.synthetic,
    distanceToFarmM: Math.round(near.d),
    entry: [r1(near.q[0]), r1(near.q[1])],
    neighbors: [],
    access: null,
    route: null,
  });
}
function toLocalRaw(p: P): P {
  return toLocal(p) as P;
}

// sąsiedztwo: wierzchołek jednej działki w odległości ≤ 1 m od krawędzi drugiej
const boxes = worldParcels.map((p) => bbox(p.polygon as P[]));
for (let i = 0; i < worldParcels.length; i++) {
  for (let j = i + 1; j < worldParcels.length; j++) {
    const A = boxes[i]!,
      B = boxes[j]!;
    if (A[0] > B[2] + 1 || B[0] > A[2] + 1 || A[1] > B[3] + 1 || B[1] > A[3] + 1) continue;
    const pa = worldParcels[i]!.polygon as P[],
      pb = worldParcels[j]!.polygon as P[];
    let touch = 0;
    for (const v of pa)
      if (nearestOnPath(v, pb).d <= 1) {
        touch++;
        if (touch >= 2) break;
      }
    if (touch < 2)
      for (const v of pb)
        if (nearestOnPath(v, pa).d <= 1) {
          touch++;
          if (touch >= 2) break;
        }
    if (touch >= 2) {
      worldParcels[i]!.neighbors.push(worldParcels[j]!.id);
      worldParcels[j]!.neighbors.push(worldParcels[i]!.id);
    }
  }
}

// ── 6b. graf dróg i dojazdy ──
/** Do działek bliżej niż DIRECT_M od siedliska jeździmy wprost (po własnym polu / podwórzu). */
const DIRECT_M = 150;
const roadGraph = buildRoadGraph(roads);
const farmAccess = nearestAccess(roadGraph, farmCenter as Pt);
const tree = farmAccess ? shortestTree(roadGraph, farmAccess) : null;
let routed = 0,
  direct = 0;
for (const wp of worldParcels) {
  const straight = nearestOnPath(farmCenter, wp.polygon as P[]);
  if (straight.d <= DIRECT_M || !farmAccess || !tree) {
    wp.entry = [r1(straight.q[0]), r1(straight.q[1])];
    wp.route = { pavedM: 0, dirtM: 0, offroadM: Math.round(straight.d) };
    wp.distanceToFarmM = Math.round(straight.d);
    direct++;
    continue;
  }
  // najbliższy punkt drogi do działki (po wierzchołkach wielokąta)
  let acc: RoadAccess | null = null;
  let entry: Pt = wp.polygon[0]!;
  for (const v of wp.polygon) {
    const a = nearestAccess(roadGraph, v);
    if (a && (!acc || a.offroadM < acc.offroadM)) {
      acc = a;
      entry = v;
    }
  }
  const r = acc ? routeTo(roadGraph, tree, farmAccess, acc) : null;
  if (!acc || !r) {
    wp.route = { pavedM: 0, dirtM: 0, offroadM: Math.round(straight.d * 1.3) };
    wp.distanceToFarmM = wp.route.offroadM;
    continue;
  }
  wp.access = {
    ...acc,
    t: Math.round(acc.t * 1000) / 1000,
    point: [r1(acc.point[0]), r1(acc.point[1])],
    offroadM: r1(acc.offroadM),
  };
  wp.entry = entry;
  wp.route = {
    pavedM: Math.round(r.len.pavedM),
    dirtM: Math.round(r.len.dirtM),
    offroadM: Math.round(r.len.offroadM),
  };
  wp.distanceToFarmM = wp.route.pavedM + wp.route.dirtM + wp.route.offroadM;
  routed++;
}
log(
  `graf dróg: ${roadGraph.nodes.length} węzłów, ${roadGraph.edges.length} krawędzi; dojazd drogą: ${routed}, wprost: ${direct}`,
);

// ── 7. działki sąsiednich obrębów (tło) ──
const contextParcels: ContextParcel[] = context.map((p) => ({
  id: p.id,
  polygon: simplifyRing(p.ring, 0.5).map(toLocal),
}));
const seenC = new Set(contextParcels.map((c) => c.id));
for (const f of readdirSync(join(ROOT, 'startFiles')).filter((n) => /^ms_dzialki.*\.gml$/.test(n))) {
  for (const ft of parseGml(readFileSync(join(ROOT, 'startFiles', f), 'utf8'), {
    member: /<wfs:member>/,
    swapAxes: true,
    bbox: bufBox,
  })) {
    const id = ft.props.ID_DZIALKI ?? ft.id;
    if (seenC.has(id) || parcels.has(id) || !ft.rings[0]) continue;
    seenC.add(id);
    contextParcels.push({ id, polygon: simplifyRing(ft.rings[0], 0.5).map(toLocal) });
  }
}

// ── 8. zapis ──
const all2 = worldParcels.flatMap((p) => p.polygon);
const b2 = bbox(all2 as P[]);
const world: World = {
  id: 'dworzyska',
  name: OBREB_NAME,
  obrebId: OBREB_ID,
  version: 1,
  origin: { e: E0, n: N0 },
  bounds: { minX: b2[0] - BUFFER_M, minY: b2[1] - BUFFER_M, maxX: b2[2] + BUFFER_M, maxY: b2[3] + BUFFER_M },
  farm: {
    buildingId: farmBuilding.id,
    center: [r1(farmCenter[0]), r1(farmCenter[1])],
    polygon: farmBuilding.polygon,
    access: farmAccess,
  },
  roadGraph,
  startParcels: startIds,
  parcels: worldParcels,
  buildings,
  roads,
  waterways,
  areas,
  contextParcels,
  boundary: boundary ? simplifyRing(boundary, 0.5).map(toLocal) : null,
  obreby: [
    {
      id: OBREB_ID,
      name: OBREB_NAME,
      boundary: boundary ? simplifyRing(boundary, 0.5).map(toLocal) : null,
      parcels: worldParcels.filter((p) => !p.obreb).length,
    },
    ...EXTRA_OBREBY.map((o) => ({
      id: o.id,
      name: o.name,
      boundary: extraBoundary(o.id),
      parcels: worldParcels.filter((p) => p.obreb === o.id).length,
    })),
  ],
  sources: [
    'GUGiK – ULDK (uldk.gugik.gov.pl)',
    'GUGiK – EGiB, usługa zbiorcza WFS',
    'GUGiK – BDOT10k (powiat 0606)',
  ],
  notes: [
    'Klasy gleby są szacunkowe (soilSource: estimated) – usługa zbiorcza EGiB nie udostępnia klasoużytków.',
    'Dojazdy liczone po grafie dróg BDOT10k (ostatni odcinek po miedzy, linią prostą).',
    ...EXTRA_OBREBY.map(
      (o) =>
        `Obręb ${o.name} (${o.id}) dołączony z ${o.src === 'uldk' ? 'ULDK (geodata/raw/uldk_' + o.id + '.jsonl)' : 'WFS EGiB (GML w startFiles)'}.`,
    ),
    ...(haveReal ? [] : ['Działki poza startowymi są TYMCZASOWE (synthetic: true).']),
  ],
};
mkdirSync(join(ROOT, 'public/worlds'), { recursive: true });
const outFile = join(ROOT, 'public/worlds/dworzyska.json');
writeFileSync(outFile, JSON.stringify(world));
const uses = worldParcels.reduce<Record<string, number>>(
  (acc, p) => ((acc[p.landUse] = (acc[p.landUse] ?? 0) + 1), acc),
  {},
);
log(
  `zapisano ${outFile}: działek ${worldParcels.length} ${JSON.stringify(uses)}, tło ${contextParcels.length}`,
);
for (const id of startIds) {
  const p = worldParcels.find((x) => x.id === id)!;
  log(
    `  ${id}: ${p.areaHa} ha, ${p.lengthM} × ${p.widthM} m, oś ${p.longAxisDeg}°, dojazd ${p.distanceToFarmM} m, sąsiedzi ${p.neighbors.length}`,
  );
}

/** Pasy tymczasowe równoległe do działki 227, gdy nie ma danych z ULDK. */
function generateSyntheticStrips(start: RawParcel[]): RawParcel[] {
  const base = start[0]!;
  const rect = minAreaRect(base.ring);
  const a = (rect.angleDeg * Math.PI) / 180;
  const ux: P = [Math.cos(a), Math.sin(a)],
    uy: P = [-Math.sin(a), Math.cos(a)];
  const c = centroid(base.ring);
  const out: RawParcel[] = [];
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
  for (const dir of [1, -1]) {
    let off = dir === 1 ? 10 : 25;
    for (let i = 0; i < 25; i++) {
      const w = 6 + rnd() * 20,
        len = 250 + rnd() * 350,
        shift = (rnd() - 0.5) * 150;
      const o0 = off * dir,
        o1 = (off + w) * dir;
      const pt = (s: number, o: number): P => [c[0] + ux[0] * s + uy[0] * o, c[1] + ux[1] * s + uy[1] * o];
      out.push({
        id: `TYMCZ.${dir > 0 ? 'N' : 'S'}${i + 1}`,
        synthetic: true,
        ring: [
          pt(shift - len / 2, o0),
          pt(shift + len / 2, o0),
          pt(shift + len / 2, o1),
          pt(shift - len / 2, o1),
        ],
      });
      off += w;
    }
  }
  return out;
}
