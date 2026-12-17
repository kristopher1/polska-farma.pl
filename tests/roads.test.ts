import { describe, expect, it } from 'vitest';
import {
  nearestAccess,
  pathLength,
  pointAlong,
  routeTo,
  shortestTree,
  type RoadGraph,
} from '../src/core/roads';
import { buildRoadGraph } from '../tools/import-geo/graph';

// Krzyż dróg: asfalt W–E, gruntówka S–N, skrzyżowanie w (100,0)
const g: RoadGraph = buildRoadGraph([
  {
    cls: 'gminna|utwardzona',
    points: [
      [0, 0],
      [100, 0],
      [200, 0],
    ],
  },
  {
    cls: 'wewnętrzna|gruntowa',
    points: [
      [100, -100],
      [100, 0],
      [100, 100],
    ],
  },
]);

describe('graf dróg', () => {
  it('skleja skrzyżowanie we wspólny węzeł', () => {
    expect(g.nodes.length).toBe(5);
    expect(g.edges.length).toBe(4);
  });

  it('liczy trasę po drogach z podziałem na nawierzchnię i miedzę', () => {
    const from = nearestAccess(g, [0, 10])!; // siedlisko 10 m od asfaltu
    const to = nearestAccess(g, [120, 80])!; // działka 20 m od gruntówki
    const tree = shortestTree(g, from);
    const r = routeTo(g, tree, from, to)!;
    expect(r.len.pavedM).toBeCloseTo(100);
    expect(r.len.dirtM).toBeCloseTo(80);
    expect(r.len.offroadM).toBeCloseTo(30);
    expect(r.points[0]).toEqual([0, 0]);
    expect(r.points.at(-1)).toEqual([100, 80]);
  });

  it('na tej samej krawędzi jedzie wprost', () => {
    const from = nearestAccess(g, [10, 5])!;
    const to = nearestAccess(g, [60, 5])!;
    const r = routeTo(g, shortestTree(g, from), from, to)!;
    expect(r.len.pavedM).toBeCloseTo(50);
  });

  it('dołącza wiszący koniec drogi z małą szczeliną', () => {
    const g2 = buildRoadGraph([
      {
        cls: 'x|utwardzona',
        points: [
          [0, 0],
          [100, 0],
        ],
      },
      {
        cls: 'x|gruntowa',
        points: [
          [50, 3],
          [50, 100],
        ],
      },
    ]);
    const from = nearestAccess(g2, [0, 0])!;
    const to = nearestAccess(g2, [50, 100])!;
    expect(routeTo(g2, shortestTree(g2, from), from, to)).not.toBeNull();
  });

  it('wyznacza punkt na łamanej', () => {
    const path: [number, number][] = [
      [0, 0],
      [10, 0],
      [10, 10],
    ];
    expect(pathLength(path)).toBe(20);
    expect(pointAlong(path, 0.75).p).toEqual([10, 5]);
  });
});
