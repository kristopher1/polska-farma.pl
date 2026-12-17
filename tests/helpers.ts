import { loadBundledContent } from '../src/core/content/data';
import { newGame } from '../src/core/newGame';
import { Simulation } from '../src/core';
import { indexWorld, type World, type WorldParcel } from '../src/core/world';

/** Mały świat testowy: 3 działki startowe + 2 sąsiednie na sprzedaż. */
export function testWorld(): World {
  const strip = (
    id: string,
    y: number,
    w: number,
    len: number,
    soil: WorldParcel['soil'] = 'IIIa',
  ): WorldParcel => ({
    id,
    nr: id.split('.').pop()!,
    areaHa: (w * len) / 10000,
    polygon: [
      [0, y],
      [len, y],
      [len, y + w],
      [0, y + w],
    ],
    centroid: [len / 2, y + w / 2],
    longAxisDeg: 0,
    lengthM: len,
    widthM: w,
    landUse: 'arable',
    soil,
    soilSource: 'estimated',
    synthetic: false,
    distanceToFarmM: 400,
    entry: [len, y],
    neighbors: [],
  });
  const parcels = [
    strip('T.227', 0, 13, 465),
    strip('T.234', 13, 7.2, 219),
    strip('T.240', 20.2, 6.1, 220),
    strip('T.300', 26.3, 20, 400, 'II'),
    strip('T.301', 46.3, 15, 300, 'V'),
  ];
  parcels[3]!.neighbors = ['T.240'];
  parcels[2]!.neighbors = ['T.300', 'T.234'];
  return {
    id: 'test',
    name: 'Test',
    obrebId: 'T',
    version: 1,
    origin: { e: 0, n: 0 },
    bounds: { minX: -100, minY: -100, maxX: 600, maxY: 200 },
    farm: { buildingId: 'b', center: [460, 5], polygon: [] },
    startParcels: ['T.227', 'T.234', 'T.240'],
    parcels,
    buildings: [],
    roads: [],
    waterways: [],
    areas: [],
    contextParcels: [],
    boundary: null,
    sources: [],
    notes: [],
  };
}

export function newSim(seed = 42, mode: 'normal' | 'god' = 'normal') {
  const content = loadBundledContent();
  const world = indexWorld(testWorld());
  const state = newGame(content, world, { farmName: 'Test', mode, tractorId: 'ursus-c330', seed });
  return new Simulation(state, content, world);
}

export function machineByDef(sim: Simulation, defId: string): string {
  const m = Object.values(sim.state.machines).find((x) => x.defId === defId);
  if (!m) throw new Error('brak maszyny ' + defId);
  return m.id;
}

/** Przewija czas, aż wszystkie zadania się skończą. */
export function runJobs(sim: Simulation, maxTicks = 10000): void {
  let n = 0;
  while (sim.state.jobs.length && n++ < maxTicks) sim.advance(1);
}
