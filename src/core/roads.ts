import type { Pt } from './world';

/**
 * Graf dróg (z BDOT10k). Węzły = wierzchołki linii dróg sklejone z tolerancją,
 * krawędzie = odcinki z długością i nawierzchnią. Moduł czysty – używany przez importer,
 * rdzeń (czasy dojazdu) i renderer (trasa maszyny).
 */
export interface RoadGraph {
  nodes: Pt[];
  /** [węzeł A, węzeł B, długość m, nawierzchnia: 0 = utwardzona, 1 = gruntowa] */
  edges: [number, number, number, 0 | 1][];
}

/** Punkt dostępu do grafu: rzut na krawędź `edge` w ułamku `t` (od węzła A). */
export interface RoadAccess {
  edge: number;
  t: number;
  point: Pt;
  offroadM: number; // odległość od drogi do działki / siedliska (jazda po miedzy)
}

export interface RouteLength {
  pavedM: number;
  dirtM: number;
  offroadM: number;
}

export interface ShortestTree {
  dist: Float64Array;
  prevEdge: Int32Array; // krawędź, którą doszliśmy do węzła (-1 = źródło / brak)
}

/** Dijkstra od punktu dostępu (np. siedliska) do wszystkich węzłów. */
export function shortestTree(g: RoadGraph, from: RoadAccess): ShortestTree {
  const n = g.nodes.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prevEdge = new Int32Array(n).fill(-1);
  const adj = adjacency(g);
  const heap = new MinHeap();
  const e0 = g.edges[from.edge]!;
  dist[e0[0]] = from.t * e0[2];
  dist[e0[1]] = (1 - from.t) * e0[2];
  heap.push(e0[0], dist[e0[0]]!);
  heap.push(e0[1], dist[e0[1]]!);
  while (heap.size) {
    const [u, d] = heap.pop();
    if (d > dist[u]!) continue;
    for (const ei of adj[u]!) {
      const e = g.edges[ei]!;
      const v = e[0] === u ? e[1] : e[0];
      const nd = d + e[2];
      if (nd < dist[v]!) {
        dist[v] = nd;
        prevEdge[v] = ei;
        heap.push(v, nd);
      }
    }
  }
  return { dist, prevEdge };
}

const adjCache = new WeakMap<RoadGraph, number[][]>();
function adjacency(g: RoadGraph): number[][] {
  let a = adjCache.get(g);
  if (a) return a;
  a = g.nodes.map(() => [] as number[]);
  g.edges.forEach((e, i) => {
    a![e[0]]!.push(i);
    a![e[1]]!.push(i);
  });
  adjCache.set(g, a);
  return a;
}

/**
 * Trasa ze źródła drzewa do punktu dostępu `to`: lista punktów (od źródła) i długości wg nawierzchni.
 * Zwraca null, gdy punkt jest w innej składowej grafu.
 */
export function routeTo(
  g: RoadGraph,
  tree: ShortestTree,
  from: RoadAccess,
  to: RoadAccess,
): { points: Pt[]; len: RouteLength } | null {
  const e = g.edges[to.edge]!;
  const viaA = tree.dist[e[0]]! + to.t * e[2];
  const viaB = tree.dist[e[1]]! + (1 - to.t) * e[2];
  const len: RouteLength = { pavedM: 0, dirtM: 0, offroadM: from.offroadM + to.offroadM };
  const add = (edge: number, part: number) => {
    const ed = g.edges[edge]!;
    if (ed[3] === 1) len.dirtM += ed[2] * part;
    else len.pavedM += ed[2] * part;
  };
  // ta sama krawędź – jedziemy wprost
  if (to.edge === from.edge) {
    add(to.edge, Math.abs(to.t - from.t));
    return { points: [from.point, to.point], len };
  }
  if (!Number.isFinite(Math.min(viaA, viaB))) return null;
  const endNode = viaA <= viaB ? e[0] : e[1];
  add(to.edge, viaA <= viaB ? to.t : 1 - to.t);
  const pts: Pt[] = [to.point, g.nodes[endNode]!];
  let v = endNode;
  let guard = 0;
  while (tree.prevEdge[v]! >= 0 && guard++ < 100000) {
    const ei = tree.prevEdge[v]!;
    const ed = g.edges[ei]!;
    add(ei, 1);
    v = ed[0] === v ? ed[1] : ed[0];
    pts.push(g.nodes[v]!);
  }
  // v leży na krawędzi startowej – dokładamy odcinek od punktu startu
  const fe = g.edges[from.edge]!;
  add(from.edge, v === fe[0] ? from.t : 1 - from.t);
  pts.push(from.point);
  return { points: pts.reverse(), len };
}

class MinHeap {
  private k: number[] = [];
  private p: number[] = [];
  get size() {
    return this.k.length;
  }
  push(key: number, pri: number) {
    this.k.push(key);
    this.p.push(pri);
    let i = this.k.length - 1;
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (this.p[j]! <= this.p[i]!) break;
      this.swap(i, j);
      i = j;
    }
  }
  pop(): [number, number] {
    const top: [number, number] = [this.k[0]!, this.p[0]!];
    const lk = this.k.pop()!,
      lp = this.p.pop()!;
    if (this.k.length) {
      this.k[0] = lk;
      this.p[0] = lp;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1,
          r = l + 1;
        let m = i;
        if (l < this.k.length && this.p[l]! < this.p[m]!) m = l;
        if (r < this.k.length && this.p[r]! < this.p[m]!) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }
  private swap(a: number, b: number) {
    [this.k[a], this.k[b]] = [this.k[b]!, this.k[a]!];
    [this.p[a], this.p[b]] = [this.p[b]!, this.p[a]!];
  }
}

/** Najbliższy punkt grafu do punktu p (przeszukanie liniowe – używane w importerze i testach). */
export function nearestAccess(g: RoadGraph, p: Pt): RoadAccess | null {
  let best: RoadAccess | null = null;
  g.edges.forEach((e, i) => {
    const a = g.nodes[e[0]]!,
      b = g.nodes[e[1]]!;
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
    const q: Pt = [a[0] + t * dx, a[1] + t * dy];
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (!best || d < best.offroadM) best = { edge: i, t, point: q, offroadM: d };
  });
  return best;
}

/** Długość łamanej. */
export function pathLength(path: Pt[]): number {
  let s = 0;
  for (let i = 1; i < path.length; i++)
    s += Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]);
  return s;
}

/** Punkt i kierunek na łamanej w ułamku k ∈ [0,1] jej długości. */
export function pointAlong(path: Pt[], k: number): { p: Pt; heading: number } {
  const total = pathLength(path);
  let left = Math.max(0, Math.min(1, k)) * total;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!,
      b = path[i]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const heading = Math.atan2(b[1] - a[1], b[0] - a[0]);
    if (left <= len || i === path.length - 1) {
      const f = len > 0 ? Math.min(1, left / len) : 1;
      return { p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], heading };
    }
    left -= len;
  }
  return { p: path[0] ?? [0, 0], heading: 0 };
}
