import {
  ContentSchema,
  type AnimalDef,
  type BuildingDef,
  type ContentData,
  type CropDef,
  type CommodityDef,
  type MachineDef,
} from './schema';

/** Katalogi gry z indeksami po id. Tworzone raz przy starcie (walidacja zod). */
export interface Content extends ContentData {
  crop(id: string): CropDef;
  commodity(id: string): CommodityDef;
  machine(id: string): MachineDef;
  building(id: string): BuildingDef;
  animal(id: string): AnimalDef;
  machineName(id: string): string;
  brandModel(id: string): { brand: string; model: string };
  /** Wybór nakładki nazw (prawdziwe / fikcyjne marki). */
  setNameSet(set: 'real' | 'fictional'): void;
}

export function buildContent(raw: unknown): Content {
  const data = ContentSchema.parse(raw);
  const crops = new Map(data.crops.map((c) => [c.id, c]));
  const commodities = new Map(data.commodities.map((c) => [c.id, c]));
  const machines = new Map(data.machines.map((m) => [m.id, m]));
  const buildings = new Map(data.buildings.map((b) => [b.id, b]));
  const animals = new Map(data.animals.map((a) => [a.id, a]));
  for (const a of data.animals) {
    const ref = a.product?.commodity ?? a.fattening?.commodity;
    if (ref && !commodities.has(ref)) throw new Error(`Zwierzę ${a.id}: nieznany towar ${ref}`);
  }
  if (buildings.size !== data.buildings.length)
    throw new Error('Zdublowane id budynków w data/buildings.json');
  if (machines.size !== data.machines.length) throw new Error('Zdublowane id maszyn w data/machines.json');
  for (const b of data.buildings) {
    for (const id of [...(b.process?.inputs ?? []), ...(b.process?.outputs.map((o) => o.commodity) ?? [])])
      if (!commodities.has(id)) throw new Error(`Budynek ${b.id}: nieznany towar ${id}`);
    for (const id of Object.keys(b.shop?.demand ?? {}))
      if (!commodities.has(id)) throw new Error(`Sklep ${b.id}: nieznany towar ${id}`);
  }
  for (const p of data.skills.perks)
    if (!data.skills.branches[p.branch]) throw new Error(`Umiejętność ${p.id}: nieznana gałąź ${p.branch}`);
  for (const c of data.crops) {
    if (!commodities.has(c.commodity)) throw new Error(`Uprawa ${c.id}: nieznany towar ${c.commodity}`);
    if (!commodities.has(c.seed)) throw new Error(`Uprawa ${c.id}: nieznany materiał siewny ${c.seed}`);
  }
  for (const id of [...data.starter.tractorChoices, ...data.starter.equipment]) {
    if (!machines.has(id)) throw new Error(`Zestaw startowy: nieznana maszyna ${id}`);
  }
  const get =
    <T>(m: Map<string, T>, kind: string) =>
    (id: string): T => {
      const v = m.get(id);
      if (!v) throw new Error(`Nieznany ${kind}: ${id}`);
      return v;
    };
  let active: 'real' | 'fictional' = 'real';
  const brandModel = (id: string) =>
    data.nameSets[active][id] ?? data.nameSets.real[id] ?? { brand: '', model: id };
  return {
    ...data,
    brandModel,
    setNameSet: (set) => {
      active = set;
    },
    crop: get(crops, 'uprawa'),
    commodity: get(commodities, 'towar'),
    machine: get(machines, 'maszyna'),
    building: get(buildings, 'budynek'),
    animal: get(animals, 'zwierzę'),
    machineName: (id) => {
      const n = brandModel(id);
      return `${n.brand} ${n.model}`.trim();
    },
  };
}
