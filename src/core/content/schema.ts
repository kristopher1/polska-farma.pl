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
  /** Grupa do płodozmianu. */
  group: z.enum(['cereal', 'oilseed', 'root', 'corn', 'grass']),
  /** Optymalny odczyn gleby [min, max]. */
  phRange: z.tuple([z.number(), z.number()]),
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
  storage: z.enum(['grain', 'roots', 'hay', 'manure']).optional(),
  /** Pasza: grupa (treściwa / objętościowa) i wartość względem 1 kg zboża / siana. */
  feed: z.object({ group: z.enum(['grain', 'roughage']), value: z.number().positive() }).optional(),
  /** Produkt zwierzęcy sprzedawany przy odbiorze (mleko, jaja, żywiec) – nie trafia do magazynu. */
  collected: z.boolean().optional(),
  /** Powstaje w gospodarstwie (obornik) – nie do kupienia w sklepie. */
  produced: z.boolean().optional(),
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
  // obornik: rozrzucanie przed orką / siewem
  'manure',
  // wapnowanie (odczyn gleby)
  'lime',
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

export const STORAGE_KINDS = ['grain', 'roots', 'hay', 'fuel', 'manure'] as const;
export const ANIMAL_PLACES = ['hens', 'pigs', 'cows'] as const;
export type AnimalPlace = (typeof ANIMAL_PLACES)[number];

export const AnimalDefSchema = z.object({
  id: z.string(),
  name: z.string(),
  unit: z.string(),
  icon: z.string(),
  place: z.enum(ANIMAL_PLACES),
  price: z.number().positive(),
  saleValue: z.number().nonnegative(),
  ration: z.object({ grain: z.number().nonnegative(), roughage: z.number().nonnegative() }),
  product: z
    .object({
      commodity: z.string(),
      perDay: z.number().positive(),
      collectEveryDays: z.number().int().positive(),
    })
    .optional(),
  fattening: z
    .object({
      startKg: z.number().positive(),
      gainKgPerDay: z.number().positive(),
      readyKg: z.number().positive(),
      maxKg: z.number().positive(),
      commodity: z.string(),
    })
    .optional(),
  manurePerDay: z.number().nonnegative(),
  upkeepPerDay: z.number().nonnegative(),
  vetCostPerHead: z.number().nonnegative(),
  laborHoursPerDay: z.number().nonnegative(),
  buyStep: z.number().int().positive(),
});
export type AnimalDef = z.infer<typeof AnimalDefSchema>;
export type StorageKind = (typeof STORAGE_KINDS)[number];

export const BuildingDefSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: z.enum(['house', 'fuel', 'machines', 'storage', 'animals', 'processing', 'other']),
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
    manure: z.number().nonnegative().optional(),
    hens: z.number().int().nonnegative().optional(),
    pigs: z.number().int().nonnegative().optional(),
    cows: z.number().int().nonnegative().optional(),
  }),
  /** Przetwórnia: dzienna przerobowa (w jednostce surowca), wydajność produktów na jednostkę surowca. */
  process: z
    .object({
      inputs: z.array(z.string()).min(1),
      ratePerDay: z.number().positive(),
      outputs: z.array(z.object({ commodity: z.string(), per: z.number().positive() })).min(1),
      costPerUnit: z.number().nonnegative(),
      unitLabel: z.string(),
    })
    .optional(),
  /** Sklep przy gospodarstwie: dzienny popyt (jednostki towaru) i narzut względem ceny skupu. */
  shop: z.object({ premium: z.number(), demand: z.record(z.string(), z.number()) }).optional(),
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
  wear: z.object({
    conditionPerWorkHour: z.number(),
    repairCostPerPointPerHp: z.number(),
    repairMaxPriceShare: z.number(),
  }),
  delivery: z.object({
    materialsHours: z.number(),
    machineHours: z.number(),
    speedUpZlPerGameHour: z.number(),
  }),
  fuelPricePerL: z.number(),
  fuel: z.object({ stationPremium: z.number().nonnegative() }),
  animals: z.object({
    healthGainFed: z.number(),
    healthLossUnfed: z.number(),
    sickHealth: z.number(),
    baseDeathChance: z.number(),
    sickDeathChance: z.number(),
    vetHealth: z.number(),
    newAnimalHealth: z.number(),
  }),
  manure: z.object({ tPerHa: z.number().positive() }),
  village: z.object({
    farmers: z.number().int(),
    retiringListingFactor: z.number(),
    tenderEveryDays: z.number(),
    tenderDays: z.number(),
    tenderStartFactor: z.number(),
    tenderDepositShare: z.number(),
    bidders: z.tuple([z.number().int(), z.number().int()]),
    bidRange: z.tuple([z.number(), z.number()]),
    consolidationFee: z.number(),
    consolidationPerParcel: z.number(),
    consolidationDays: z.number(),
  }),
  skills: z.object({
    xpPerHa: z.number(),
    xpPerJob: z.number(),
    xpPerSaleZl: z.number(),
    levelXp: z.number(),
  }),
  agronomy: z.object({
    sameCrop: z.number(),
    cerealAfterCereal: z.number(),
    cerealAfterBreak: z.number(),
    breakAfterCereal: z.number(),
    cornAfterCorn: z.number(),
    historyYears: z.number().int(),
    phBySoil: z.record(z.string(), z.number()),
    phNoise: z.number(),
    phLowPenalty: z.number(),
    phHighPenalty: z.number(),
    phMinFactor: z.number(),
    fertilizeAcid: z.number(),
    harvestAcid: z.number(),
    limeTPerHa: z.number(),
    limeRaise: z.number(),
    phMax: z.number(),
    soilTestCost: z.number(),
    soilTestYears: z.number(),
  }),
  loans: z.object({
    working: z.object({
      name: z.string(),
      rate: z.number(),
      minMonths: z.number().int(),
      maxMonths: z.number().int(),
    }),
    investment: z.object({
      name: z.string(),
      rate: z.number(),
      minMonths: z.number().int(),
      maxMonths: z.number().int(),
    }),
    capacityFactor: z.number(),
    buildingValueFactor: z.number(),
    minAmount: z.number(),
    earlyFee: z.number(),
    overdraftRate: z.number(),
  }),
  subsidies: z.object({
    window: z.tuple([z.tuple([z.number(), z.number()]), z.tuple([z.number(), z.number()])]),
    minHa: z.number(),
    basicPerHa: z.number(),
    redistributivePerHa: z.number(),
    redistributiveMaxHa: z.number(),
    ecoManurePerHa: z.number(),
    advanceShare: z.number(),
    advanceDate: z.tuple([z.number(), z.number()]),
    finalDate: z.tuple([z.number(), z.number()]),
  }),
  workers: z.object({
    ownerAnimalHours: z.number(),
    workerAnimalHours: z.number(),
    candidates: z.number().int().nonnegative(),
    refreshDays: z.number().int().positive(),
    skill: range,
    care: range,
    permanentWage: range,
    seasonalDailyWage: range,
    seasonalDays: range,
    severanceMonths: z.number(),
    laborShortHealthLoss: z.number(),
  }),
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
    tierWeights: z.record(z.string(), z.number()).optional(),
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

export const PERK_KINDS = [
  'workSpeed',
  'breakdown',
  'fuel',
  'yield',
  'seed',
  'animalProduction',
  'mortality',
  'feed',
  'sellPrice',
  'buyPrice',
  'loanRate',
] as const;
export type PerkKind = (typeof PERK_KINDS)[number];
export const PerkDefSchema = z.object({
  id: z.string(),
  branch: z.string(),
  tier: z.number().int().positive(),
  name: z.string(),
  desc: z.string(),
  effect: z.object({ kind: z.enum(PERK_KINDS), value: z.number() }),
});
export type PerkDef = z.infer<typeof PerkDefSchema>;

export const ContentSchema = z.object({
  crops: z.array(CropDefSchema),
  commodities: z.array(CommodityDefSchema),
  machines: z.array(MachineDefSchema),
  buildings: z.array(BuildingDefSchema),
  animals: z.array(AnimalDefSchema),
  starter: z.object({ tractorChoices: z.array(z.string()), equipment: z.array(z.string()) }),
  nameSets: z.object({
    real: z.record(z.string(), z.object({ brand: z.string(), model: z.string() })),
    fictional: z.record(z.string(), z.object({ brand: z.string(), model: z.string() })),
  }),
  balance: BalanceSchema,
  skills: z.object({ branches: z.record(z.string(), z.string()), perks: z.array(PerkDefSchema) }),
});
export type ContentData = z.infer<typeof ContentSchema>;
