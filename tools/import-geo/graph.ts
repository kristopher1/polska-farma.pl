import type { RoadGraph } from '../../src/core/roads';
import type { Pt, WorldRoad } from '../../src/core/world';

/**
 * Graf z linii dróg BDOT10k: wierzchołki sklejane z tolerancją `snap` (m),
 * wiszące końce linii dołączane do najbliższego węzła w promieniu `join` (m) –
 * w BDOT10k skrzyżowania zwykle są wspólnymi wierzchołkami, ale zdarzają się drobne szczeliny.
 */
export function buildRoadGraph(roads: WorldRoad[], snap = 1, join = 8): RoadGraph {
  const nodes: Pt[] = [];
  const index = new Map<string, number>();
  const key = (p: Pt) => `${Math.round(p[0] / snap)}|${Math.round(p[1] / snap)}`;
  const nodeOf = (p: Pt) => {
    const k = key(p);
    let i = index.get(k);
    if (i === undefined) {
      i = nodes.length;
      nodes.push([Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]);
      index.set(k, i);
    }
    return i;
  };
  const edges: RoadGraph['edges'] = [];
  const seen = new Set<string>();
  const degree: number[] = [];
  const lineOf: number[] = [];
  roads.forEach((r, li) => {
    const surf: 0 | 1 = r.cls.endsWith('gruntowa') ? 1 : 0;
    for (let i = 0; i + 1 < r.points.length; i++) {
      const a = nodeOf(r.points[i]!),
        b = nodeOf(r.points[i + 1]!);
      lineOf[a] ??= li;
      lineOf[b] ??= li;
      if (a === b) continue;
      const k = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const len = Math.hypot(nodes[b]![0] - nodes[a]![0], nodes[b]![1] - nodes[a]![1]);
      edges.push([a, b, Math.round(len * 10) / 10, surf]);
      degree[a] = (degree[a] ?? 0) + 1;
      degree[b] = (degree[b] ?? 0) + 1;
    }
  });
  // wiszące końce → najbliższy punkt innej drogi (skrzyżowanie „T”: dzielimy krawędź w punkcie rzutu)
  const lineOfEdge = edges.map((e) => lineOf[e[0]]);
  for (let i = 0; i < nodes.length; i++) {
    if (degree[i] !== 1) continue;
    const p = nodes[i]!;
    let best = -1,
      bd = join,
      bt = 0;
    edges.forEach((e, ei) => {
      if (e[0] === i || e[1] === i || lineOfEdge[ei] === lineOf[i]) return;
      const a = nodes[e[0]]!,
        b = nodes[e[1]]!;
      const dx = b[0] - a[0],
        dy = b[1] - a[1];
      const l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
      const d = Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
      if (d < bd) {
        bd = d;
        best = ei;
        bt = t;
      }
    });
    if (best < 0) continue;
    const e = edges[best]!;
    let target: number;
    if (bt * e[2] < snap * 2) target = e[0];
    else if ((1 - bt) * e[2] < snap * 2) target = e[1];
    else {
      const a = nodes[e[0]]!,
        b = nodes[e[1]]!;
      target = nodes.length;
      nodes.push([
        Math.round((a[0] + bt * (b[0] - a[0])) * 10) / 10,
        Math.round((a[1] + bt * (b[1] - a[1])) * 10) / 10,
      ]);
      lineOf[target] = lineOfEdge[best] ?? -1;
      degree[target] = 3;
      const tail: RoadGraph['edges'][number] = [target, e[1], Math.round(e[2] * (1 - bt) * 10) / 10, e[3]];
      edges[best] = [e[0], target, Math.round(e[2] * bt * 10) / 10, e[3]];
      edges.push(tail);
      lineOfEdge.push(lineOfEdge[best]);
    }
    const tp = nodes[target]!;
    edges.push([i, target, Math.round(Math.hypot(tp[0] - p[0], tp[1] - p[1]) * 10) / 10, 1]);
    lineOfEdge.push(lineOf[i]);
    degree[i] = 2;
  }
  return { nodes, edges };
}
