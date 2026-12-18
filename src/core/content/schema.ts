import { z } from 'zod';

/** Klasy bonitacyjne gleb (polska klasyfikacja gruntów ornych). */
export const SOIL_CLASSES = ['I', 'II', 'IIIa', 'IIIb', 'IVa', 'IVb', 'V', 'VI'] as const;
export const SoilClassSchema = z.enum(SOIL_CLASSES);
export type SoilClass = z.infer<typeof SoilClassSchema>;

const MonthDay = z.tuple([z.number().int().min(1).max(12), z.number().int().min(1).max(31)]);
const soilMap = z.record(SoilClassSchema, z.number());
const range = z.tuple([z.number(), z.number()]);

export const CropDefSchema = z.object({
  id: z.string(),
  name: z.string(),
  commodity: z.string(),
  seed: z.string(),
  winter: z.boolean(),
  sowWindow: z.tuple([MonthDay, MonthDay]),
  baseTempC: z.number(),
  stagesGdd: z.array(z.number().positive()).length(5),
  baseYieldTph: z.number().positive(),
  seedKgPerHa: z.number().nonnegative(),
  fertKgPerHa: z.number().nonnegative(),
  sprayLPerHa: z.number().nonnegative(),
  color: z.string(),
});
export type CropDef = z.infer<typeof CropDefSchema>;

export const CommodityDefSchema = z.object({
  id: z.string(),
  name: z.string(),
  unit: z.enum(['t', 'kg', 'l', 'szt']),
  basePrice: z.number().positive(),
  sigma: z.number().nonnegative(),
  harvestDip: z.number().nonnegative(),
  sellable: z.boolean(),
  /** Materiał o zmiennej cenie zakupu (notowanie dzienne), np. olej napędowy. */
  marketPrice: z.boolean().optional(),
  /** Rodzaj magazynu na siedlisku (pojemność dają budynki); brak = bez limitu. */
  storage: z.enum(['grain', 'roots', 'hay']).optional(),
});
export type CommodityDef = z.infer<typeof CommodityDefSchema>;

export const OPERATIONS = [
  'plough',
  'cultivate',
  'sow',
  'fertilize',
  'spray',
  'harvest',
  'transport',
  // łąka: koszenie → przetrząsanie → zgrabianie → prasowanie → owijanie → zbiór bel
  'mow',
  'ted',
  'rake',
  'bale',
  'wrap',
  'collect',
] as const;
export const OperationSchema = z.enum(OPERATIONS);
export type Operation = z.infer<typeof OperationSchema>;

export const MachineDefSchema = z.object({
  id: z.string(),
  category: z.enum([
    'tractor',
    'plough',
    'cultivator',
    'seeder',
    'spreader',
    'sprayer',
    'combine',
    'trailer',
    'loader',
    'mower',
    'tedder',
    'rake',
    'baler',
    'wrapper',
    'other',
  ]),
  tier: z.enum(['pl-classic', 'eastern', 'western-old', 'western-new']),
  ageClass: z.enum(['old', 'mid', 'new']),
  powerHp: z.number().positive().optional(),
  requiredHp: z.number().positive().optional(),
  workWidthM: z.number().positive().optional(),
  workSpeedKmh: z.number().positive().optional(),
  roadSpeedKmh: z.number().positive().optional(),
  fuelLph: z.number().nonnegative().optional(),
  capacity: z.object({ amount: z.number().positive(), unit: z.enum(['t', 'kg', 'l', 'bales']) }).optional(),
  selfPropelled: z.boolean().optional(),
  /** Prasa: kostki (siano) albo bele okrągłe (siano lub sianokiszonka). */
  baleKind: z.enum(['square', 'round']).optional(),
  price: z.number().positive(),
  operations: z.array(OperationSchema),
  icon: z.string(),
  color: z.string(),
});
export type MachineDef = z.infer<typeof MachineDefSchema>;

export const STORAGE_KINDS = ['grain', 'roots', 'hay', 'fuel'] as const;
export type StorageKind = (typeof STORAGE_KINDS)[number];

export const BuildingDefSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: z.enum(['house', 'fuel', 'machines', 'storage', 'animals', 'other']),
  /** Wymiary w komórkach siatki (w – wzdłuż pasa, h – w poprzek). */
  w: z.number().int().positive(),
  h: z.number().int().positive(),
  price: z.number().nonnegative(),
  buildDays: z.number().nonnegative(),
  maintenancePerYear: z.number().nonnegative(),
  provides: z.object({
    machineSlots: z.number().int().nonnegative().optional(),
    grain: z.number().nonnegative().optional(),
    roots: z.number().nonnegative().optional(),
    hay: z.number().nonnegative().optional(),
    fuel: z.number().nonnegative().optional(),
  }),
  /** Budynek istniejący (z mapy) – nie do rozbiórki ani kupna. */
  fixed: z.boolean().optional(),
  round: z.boolean().optional(),
  color: z.string(),
  roof: z.string(),
  icon: z.string(),
});
export type BuildingDef = z.infer<typeof BuildingDefSchema>;

export const NameSetSchema = z.object({
  names: z.record(z.string(), z.object({ brand: z.string(), model: z.string() })),
});

export const BalanceSchema = z.object({
  startCash: z.object({ normal: z.number(), god: z.number() }),
  startDate: z.object({ month: z.number(), day: z.number(), hour: z.number() }),
  climate: z.object({
    meanTempC: z.array(z.number()).length(12),
    tempNoiseC: z.number(),
    rainChance: z.array(z.number()).length(12),
  }),
  soilYieldFactor: soilMap,
  yield: z.object({
    noFertilizer: z.number(),
    noSpray: z.number(),
    noCultivation: z.number(),
    lateSowPerDay: z.number(),
    noise: z.number(),
  }),
  work: z.object({
    efficiency: z.number(),
    turnMinutes: z.object({ old: z.number(), mid: z.number(), new: z.number() }),
    roadFactor: z.number(),
    hpReserveBonusMax: z.number(),
    dirtSpeedFactor: z.number(),
    offroadSpeedFactor: z.number(),
  }),
  wear: z.object({ conditionPerWorkHour: z.number(), repairCostPerPointPerHp: z.number() }),
  delivery: z.object({
    materialsHours: z.number(),
    machineHours: z.number(),
    speedUpZlPerGameHour: z.number(),
  }),
  fuelPricePerL: z.number(),
  fuel: z.object({ stationPremium: z.number().nonnegative() }),
  buildings: z.object({
    overflowSellFactor: z.number(),
    outdoorWearPerDay: z.number(),
    demolishFactor: z.number(),
    cancelRefund: z.number(),
  }),
  breakdown: z.object({
    perHour: z.object({ old: z.number(), mid: z.number(), new: z.number() }),
    conditionScale: z.number().positive(),
    hoursScale: z.number().positive(),
    delayH: range,
    costPerHp: range,
    conditionLoss: range,
  }),
  usedMarket: z.object({
    maxListings: z.number().int().nonnegative(),
    newChancePerDay: z.number(),
    lifeDays: range,
    condition: range,
    hoursPerConditionPoint: z.number(),
    priceNoise: z.number(),
    maxJitter: z.number(),
    dealerMargin: z.number(),
    deliveryHours: z.number(),
  }),
  forecastDays: z.number().int().min(1).max(14),
  meadow: z.object({
    baseTempC: z.number(),
    growthPerDegree: z.number(),
    maxTph: z.number(),
    minMowTph: z.number(),
    winterLossPerDay: z.number(),
    startMoisture: z.number(),
    dryPerDay: z.object({ mown: z.number(), tedded: z.number(), raked: z.number() }),
    tedDryBonus: z.number(),
    rainWetting: z.number(),
    rainQualityLoss: z.number(),
    lyingQualityLossPerDay: z.number(),
    hayMaxMoisture: z.number(),
    haylageMaxMoisture: z.number(),
    haylageMassFactor: z.number(),
    bale: z.object({
      square: z.object({ t: z.number() }),
      round: z.object({ t: z.number(), haylageT: z.number() }),
    }),
    unwrappedHaylageLossPerDay: z.number(),
    baleRainLossPerDay: z.number(),
    collectMinPerBale: z.object({ square: z.number(), round: z.number() }),
    wrapMinPerBale: z.number(),
    filmRollsPerBale: z.number(),
    trailerT: z.number(),
    npcMowChancePerDay: z.number(),
  }),
  finance: z.object({
    interestRatePerYear: z.number(),
    agriTaxPerHaYear: z.number(),
    taxInstallments: z.array(z.tuple([z.number(), z.number()])),
    machineResale: z.object({ base: z.number(), perCondition: z.number() }),
    statsDays: z.number().int().positive(),
  }),
  difficulty: z.record(
    z.enum(['easy', 'normal', 'hard']),
    z.object({ name: z.string(), startCash: z.number(), yield: z.number(), sellPrice: z.number() }),
  ),
  starterInventory: z.record(z.string(), z.number()),
  godInventory: z.record(z.string(), z.number()),
  land: z.object({
    pricePerHa: soilMap,
    forSaleChance: z.number(),
    neighborForSaleChance: z.number(),
    sellToNpcFactor: z.number(),
    trendPerYear: z.number(),
    sigmaPerYear: z.number(),
    meanReversion: z.number(),
    forLeaseChance: z.number(),
    neighborForLeaseChance: z.number(),
    rentRate: z.number(),
    leaseYears: z.number().int().positive(),
    leaseEndMonth: z.number().int().min(1).max(12),
  }),
});
export type Balance = z.infer<typeof BalanceSchema>;

export const ContentSchema = z.object({
  crops: z.array(CropDefSchema),
  commodities: z.array(CommodityDefSchema),
  machines: z.array(MachineDefSchema),
  buildings: z.array(BuildingDefSchema),
  starter: z.object({ tractorChoices: z.array(z.string()), equipment: z.array(z.string()) }),
  nameSets: z.object({
    real: z.record(z.string(), z.object({ brand: z.string(), model: z.string() })),
    fictional: z.record(z.string(), z.object({ brand: z.string(), model: z.string() })),
  }),
  balance: BalanceSchema,
});
export type ContentData = z.infer<typeof ContentSchema>;
