/**
 * Pobranie działek całego obrębu z ULDK (uldk.gugik.gov.pl) → geodata/raw/uldk_<obręb>.jsonl
 *
 * Usługa zbiorcza WFS EGiB nie wydaje działek gminy Izbica, więc:
 *  1. GetRegionById – granica obrębu (zapis do geodata/raw/obreb_<obręb>.txt),
 *  2. GetParcelById po kolejnych numerach N, a przy braku – N/1, N/2, … (działki dzielone),
 *  3. GetParcelByXY w punktach siatki wewnątrz granicy, których nie pokrywa żadna pobrana działka.
 *
 * Uruchomienie: npx tsx tools/import-geo/fetch-uldk.ts 060604_5.0022
 * Zapytania idą po kilka naraz, z przerwą – ULDK to usługa publiczna.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseWktPolygons } from './parsers';

type P = [number, number];
const OBREB = process.argv[2];
if (!OBREB || !/^\d{6}_\d\.\d{4}$/.test(OBREB)) throw new Error('Podaj id obrębu, np. 060604_5.0022');
const ROOT = join(import.meta.dirname, '../..');
const OUT = join(ROOT, 'geodata/raw', `uldk_${OBREB}.jsonl`);
const BASE = 'https://uldk.gugik.gov.pl/';
const CONCURRENCY = 4;
const GRID_M = 12;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function uldk(params: Record<string, string>): Promise<string | null> {
  const url = `${BASE}?${new URLSearchParams(params).toString()}`;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
      const text = (await res.text()).trim();
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const [status, ...rest] = text.split('\n');
      if (status !== '0') return null; // -1: brak obiektu
      return rest.join('\n').trim() || null;
    } catch {
      await sleep(1000 * (attempt + 1));
    }
  }
  return null;
}

function pip(p: P, r: P[]): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]!,
      [xj, yj] = r[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// ── stan: wcześniej pobrane działki (wznawianie) ──
const have = new Map<string, P[]>();
if (existsSync(OUT))
  for (const line of readFileSync(OUT, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const r = JSON.parse(line) as { id: string; wkt: string };
    const ring = parseWktPolygons(r.wkt)[0];
    if (ring) have.set(r.id, ring as P[]);
  }

function save(id: string, wkt: string, src: string): boolean {
  if (have.has(id) || !id.startsWith(OBREB + '.')) return false;
  const ring = parseWktPolygons(wkt)[0];
  if (!ring) return false;
  have.set(id, ring as P[]);
  appendFileSync(OUT, JSON.stringify({ id, wkt, src }) + '\n');
  return true;
}

async function byId(id: string): Promise<boolean> {
  if (have.has(id)) return true;
  const r = await uldk({ request: 'GetParcelById', id, result: 'id,geom_wkt', srid: '2180' });
  if (!r) return false;
  const [gotId, wkt] = r.split('|');
  return gotId && wkt ? save(gotId, wkt, 'uldk:id') || have.has(gotId) : false;
}

/** Numer N: najpierw całość, potem N/1, N/2… aż do pierwszej luki (po dwóch nieudanych z rzędu). */
async function number(n: number): Promise<boolean> {
  if (await byId(`${OBREB}.${n}`)) return true;
  let found = false,
    miss = 0;
  for (let k = 1; miss < 2 && k < 60; k++) {
    if (await byId(`${OBREB}.${n}/${k}`)) {
      found = true;
      miss = 0;
    } else miss++;
  }
  return found;
}

// 1. granica obrębu
const regionFile = join(ROOT, 'geodata/raw', `obreb_${OBREB}.txt`);
let boundary: P[] | null = null;
{
  const r = await uldk({ request: 'GetRegionById', id: OBREB, result: 'geom_wkt', srid: '2180' });
  if (r) {
    writeFileSync(regionFile, `0\n${r}\n`);
    boundary = (parseWktPolygons(r.slice(r.indexOf('SRID')))[0] as P[] | undefined) ?? null;
  }
}
if (!boundary) throw new Error('Nie udało się pobrać granicy obrębu');
console.log(`granica obrębu: ${boundary.length} wierzchołków; wcześniej pobrane działki: ${have.size}`);

// 2. kolejne numery – koniec po 80 brakach z rzędu
{
  let n = 1,
    misses = 0;
  while (misses < 80) {
    const batch = Array.from({ length: CONCURRENCY }, (_, i) => n + i);
    const res = await Promise.all(batch.map(number));
    for (const ok of res) misses = ok ? 0 : misses + 1;
    n += CONCURRENCY;
    if (n % 100 < CONCURRENCY) console.log(`  numery do ${n}: ${have.size} działek`);
    await sleep(120);
  }
  console.log(`po numerach: ${have.size} działek`);
}

// 3. dziury: punkty siatki w granicy, nieprzykryte żadną działką
{
  const xs = boundary.map((p) => p[0]),
    ys = boundary.map((p) => p[1]);
  const pts: P[] = [];
  for (let x = Math.min(...xs) + GRID_M / 2; x < Math.max(...xs); x += GRID_M)
    for (let y = Math.min(...ys) + GRID_M / 2; y < Math.max(...ys); y += GRID_M)
      if (pip([x, y], boundary)) pts.push([x, y]);
  const rings = () => [...have.values()];
  const covered = (p: P, rs: P[][]) => rs.some((r) => pip(p, r));
  let rs = rings();
  const todo = pts.filter((p) => !covered(p, rs));
  console.log(`siatka ${GRID_M} m: ${pts.length} punktów, nieprzykrytych ${todo.length}`);
  let asked = 0;
  for (let i = 0; i < todo.length; i += CONCURRENCY) {
    const batch = todo.slice(i, i + CONCURRENCY).filter((p) => !covered(p, rs.slice(-200)));
    await Promise.all(
      batch.map(async (p) => {
        asked++;
        const r = await uldk({
          request: 'GetParcelByXY',
          xy: `${p[0]},${p[1]},2180`,
          result: 'id,geom_wkt',
          srid: '2180',
        });
        if (!r) return;
        const [id, wkt] = r.split('|');
        if (id && wkt && save(id, wkt, 'uldk:xy')) rs = rings();
      }),
    );
    if (i % 400 < CONCURRENCY)
      console.log(`  dziury: ${i}/${todo.length}, zapytań ${asked}, działek ${have.size}`);
    await sleep(120);
  }
}
console.log(`gotowe: ${have.size} działek → ${OUT}`);
