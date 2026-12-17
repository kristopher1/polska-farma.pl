import { openRing, type P } from './geom';

/** WKT z ULDK: "SRID=2180;POLYGON((E N, ...))" lub MULTIPOLYGON. Zwraca pierścienie zewnętrzne. */
export function parseWktPolygons(wkt: string): P[][] {
  const body = wkt.replace(/^SRID=\d+;/, '');
  const out: P[][] = [];
  if (body.startsWith('MULTIPOLYGON')) {
    for (const m of body.matchAll(/\(\(([^()]+)\)/g)) out.push(ring(m[1]!));
  } else {
    const m = body.match(/\(\(([^()]+)\)/);
    if (m) out.push(ring(m[1]!));
  }
  return out;
  function ring(s: string): P[] {
    return openRing(s.split(',').map((t) => t.trim().split(/\s+/).map(Number) as P));
  }
}

function posList(s: string, swap: boolean): P[] {
  const n = s.trim().split(/\s+/).map(Number);
  const pts: P[] = [];
  for (let i = 0; i + 1 < n.length; i += 2) pts.push(swap ? [n[i + 1]!, n[i]!] : [n[i]!, n[i + 1]!]);
  return pts;
}

export interface GmlFeature {
  id: string;
  props: Record<string, string>;
  rings: P[][]; // dla poligonów: pierścienie zewnętrzne; dla linii: łamane
}

/**
 * Prosty parser GML 3.2 (WFS EGiB i BDOT10k) bez pełnego XML DOM – pliki mają setki MB.
 * swapAxes: EGiB (urn:ogc:def:crs:EPSG::2180) podaje „N E”, BDOT10k (EPSG:2180) podaje „E N”.
 */
export function parseGml(
  xml: string,
  opts: { member: RegExp; swapAxes: boolean; bbox?: [number, number, number, number] },
): GmlFeature[] {
  const out: GmlFeature[] = [];
  const parts = xml.split(opts.member).slice(1);
  for (const part of parts) {
    const idm = part.match(/gml:id="([^"]+)"/);
    const props: Record<string, string> = {};
    for (const m of part.matchAll(/<(?:ms|ot):(\w+)>([^<]*)<\/(?:ms|ot):\1>/g)) props[m[1]!] = m[2]!;
    const rings: P[][] = [];
    // tylko pierścienie zewnętrzne (exterior) albo łamane (LineString)
    for (const m of part.matchAll(/<gml:exterior>[\s\S]*?<gml:posList[^>]*>([^<]+)<\/gml:posList>/g))
      rings.push(openRing(posList(m[1]!, opts.swapAxes)));
    if (!rings.length)
      for (const m of part.matchAll(/<gml:LineString[\s\S]*?<gml:posList[^>]*>([^<]+)<\/gml:posList>/g))
        rings.push(posList(m[1]!, opts.swapAxes));
    if (!rings.length) continue;
    if (opts.bbox) {
      const [x0, y0, x1, y1] = opts.bbox;
      if (!rings.some((r) => r.some(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1))) continue;
    }
    out.push({ id: idm?.[1] ?? '', props, rings });
  }
  return out;
}
