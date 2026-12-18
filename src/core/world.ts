import type { SoilClass } from './content/schema';
import type { RoadAccess, RoadGraph, RouteLength } from './roads';
import { withFarmyard, type Farmyard } from './farmyard';

/** Statyczny świat (wynik tools/import-geo). Nie trafia do zapisu gry – zapis trzyma tylko id działek. */
export type Pt = [number, number]; // lokalne metry: x = wschód, y = południe (oś ekranu)

export type LandUse = 'arable' | 'meadow' | 'forest' | 'built' | 'water' | 'road' | 'other';

export interface WorldParcel {
  id: string; // identyfikator ewidencyjny, np. 060604_5.0002.227
  nr: string;
  areaHa: number; // z geometrii, przed uproszczeniem
  polygon: Pt[]; // pierścień zewnętrzny (bez powtórzenia pierwszego punktu)
  centroid: Pt;
  longAxisDeg: number; // kierunek dłuższego boku (0° = wschód, zgodnie z ruchem wskazówek zegara na ekranie)
  lengthM: number; // długość wzdłuż dłuższego boku
  widthM: number; // średnia szerokość (pole / długość)
  landUse: LandUse;
  soil: SoilClass;
  soilSource: 'egib' | 'estimated';
  synthetic: boolean; // true = działka tymczasowa (wygenerowana), nie z EGiB/ULDK
  distanceToFarmM: number; // odległość dojazdu z siedliska (na razie linia prosta × współczynnik drogi)
  entry: Pt; // punkt wjazdu na działkę
  neighbors: string[];
  /** Dojazd z siedliska: punkt na grafie dróg i długości wg nawierzchni (null = brak drogi, jazda na przełaj). */
  access: RoadAccess | null;
  route: RouteLength | null;
  /** Obręb ewidencyjny (id), gdy świat obejmuje kilka obrębów. Brak = obręb główny. */
  obreb?: string;
  /** Działka z siedliskiem: powierzchnia ewidencyjna i część zajęta przez plac (pole = reszta). */
  registryAreaHa?: number;
  farmyardHa?: number;
}

export interface WorldBuilding {
  id: string;
  polygon: Pt[];
  kind: string;
}

export interface WorldRoad {
  cls: string;
  points: Pt[];
}

export interface WorldArea {
  kind: 'forest' | 'water' | 'meadow' | 'arable' | 'built';
  polygon: Pt[];
}

/** Działki spoza obrębu (sąsiednie obręby) – tylko tło mapy, bez interakcji. */
export interface ContextParcel {
  id: string;
  polygon: Pt[];
}

export interface World {
  id: string;
  name: string;
  obrebId: string;
  version: number;
  origin: { e: number; n: number }; // EPSG:2180 punktu (0,0)
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  farm: { buildingId: string; center: Pt; polygon: Pt[]; access: RoadAccess | null };
  roadGraph: RoadGraph;
  startParcels: string[];
  parcels: WorldParcel[];
  buildings: WorldBuilding[];
  roads: WorldRoad[];
  waterways: Pt[][];
  areas: WorldArea[];
  contextParcels: ContextParcel[];
  boundary: Pt[] | null;
  /** Obręby w świecie (główny i dołączone), z granicą, jeśli znana. */
  obreby?: { id: string; name: string; boundary: Pt[] | null; parcels: number }[];
  sources: string[];
  notes: string[];
  /** Plac siedliska z siatką budowy (wyznaczany przy indeksowaniu; null = brak). */
  farmyard?: Farmyard | null;
}

export interface WorldIndex {
  world: World;
  parcel(id: string): WorldParcel;
  has(id: string): boolean;
}

export function indexWorld(raw: World): WorldIndex {
  const world = withFarmyard(raw);
  const m = new Map(world.parcels.map((p) => [p.id, p]));
  return {
    world,
    has: (id) => m.has(id),
    parcel: (id) => {
      const p = m.get(id);
      if (!p) throw new Error(`Nieznana działka: ${id}`);
      return p;
    },
  };
}
