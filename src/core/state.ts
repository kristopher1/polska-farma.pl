import type { Tick, Speed } from './time';
import type { RngState } from './rng';
import type { Operation, SoilClass } from './content/schema';

export const SCHEMA_VERSION = 10;

export type Difficulty = 'easy' | 'normal' | 'hard';

export type Surface = 'stubble' | 'ploughed' | 'cultivated' | 'sown' | 'grass';

export interface CropState {
  cropId: string;
  sownTick: Tick;
  gdd: number; // zgromadzone stopniodni
  stage: number; // 0 = wschody … 5 = dojrzałe
  /** Mnożniki plonu zebrane w trakcie sezonu (gleba, terminowość, uprawa). */
  sowFactor: number;
  fertilized: boolean;
  sprayed: boolean;
  rainDays: number;
  growDays: number;
  /** Mnożnik za przedplon (ustalony przy siewie). */
  rotation?: number;
}

/** Pokos na łące: skoszona trawa schnąca na polu. */
export interface Swath {
  stage: 'mown' | 'tedded' | 'raked';
  tons: number; // sucha masa siana na całej działce (t)
  moisture: number; // 0–1
  quality: number; // 0–1 (deszcz i leżenie obniżają)
  mownTick: Tick;
}

/** Bele leżące na łące, czekające na owinięcie / zbiór. */
export interface BaleLot {
  kind: 'square' | 'round';
  commodity: 'hay' | 'haylage';
  count: number;
  tons: number; // masa wszystkich bel (t)
  quality: number;
  wrapped: boolean;
  madeTick: Tick;
}

export interface MeadowState {
  grassTph: number; // stojąca trawa – potencjalne siano (t/ha)
  cutsThisYear: number;
  swath: Swath | null;
  bales: BaleLot | null;
}

/** Dzierżawa od sąsiada: gracz uprawia działkę, właścicielem pozostaje NPC. */
export interface Lease {
  rentPerYear: number;
  startTick: Tick;
  untilTick: Tick; // koniec umowy (po żniwach)
  nextPaymentTick: Tick; // czynsz płatny z góry za rok
  warned: boolean; // przypomnienie o końcu umowy już wysłane
}

export interface ParcelState {
  /** 'player' = gracz gospodaruje (własność albo dzierżawa – patrz `lease`). */
  owner: 'player' | 'npc';
  forSale: boolean;
  /** Oferta dzierżawy od sąsiada (czynsz zł/rok, 0 = brak oferty). */
  leaseOffer: number;
  lease?: Lease;
  /** Cena wystawienia (zł) – liczona przy wystawieniu, zmienia się z rynkiem. */
  askPrice: number;
  surface: Surface;
  crop: CropState | null;
  busyJobId: string | null;
  /** Tylko łąki (tworzone leniwie przy pierwszej aktualizacji dziennej). */
  meadow?: MeadowState;
  /** Rok, w którym na działce wykonano zabieg (warunek dopłat). */
  activeYear?: number;
  /** Rok, w którym rozrzucono obornik (ekoschemat). */
  ecoYear?: number;
  /** Gospodarstwo sąsiada, do którego należy działka (gdy owner = 'npc'). */
  npcId?: string;
  /** Pole scalone (grupa działek uprawianych razem). */
  groupId?: string;
  /** Odczyn gleby (brak = startowy, wyliczany z klasy gleby i id działki). */
  ph?: number;
  /** Ostatnie badanie gleby. */
  soilTest?: { tick: Tick; ph: number };
  /** Zbiory na działce, najnowszy pierwszy (do płodozmianu). */
  history?: { cropId: string; year: number }[];
  /** Obornik rozrzucony przed siewem – następna uprawa liczy się jako nawieziona. */
  manured?: boolean;
  /** Ostatnie wykonane zabiegi (do karty działki). */
  lastOps: { op: Operation; tick: Tick }[];
}

export interface MachineInstance {
  id: string;
  defId: string;
  condition: number; // 0-100
  hours: number; // motogodziny
  busyJobId: string | null;
  boughtTick: Tick;
}

export interface JobPhase {
  type: 'travel' | 'work' | 'return' | 'wait';
  start: Tick;
  end: Tick;
}

export interface FieldJobData {
  kind: 'field';
  parcelId: string;
  op: Operation;
  tractorId: string | null; // null dla maszyn samojezdnych (kombajn)
  implementId: string | null;
  cropId: string | null;
  consumed: { commodity: string; amount: number }[];
  passes: number;
  destination: 'store' | 'sell';
  /** Olej napędowy pobrany ze zbiornika gospodarstwa (zwracany przy anulowaniu). */
  fuelTankL?: number;
  /** Kierowca zestawu: 'owner' (gospodarz) albo id pracownika. */
  workerId?: string;
  /** Działki pola scalonego pracowane w tym zadaniu (brak = tylko parcelId). */
  members?: string[];
  /** Wylosowana przy wysyłce awaria (przestój w trakcie pracy). */
  breakdown?: Breakdown;
}

/** Awaria w trakcie pracy: maszyna staje na `delay` ticków, naprawa kosztuje `cost`. */
export interface Breakdown {
  machineId: string;
  at: Tick;
  delay: number;
  cost: number;
  conditionLoss: number;
  applied: boolean;
}

/** Oferta na giełdzie maszyn używanych. */
export interface UsedListing {
  id: string;
  defId: string;
  condition: number;
  hours: number;
  price: number;
  untilTick: Tick;
}

export interface DeliveryJobData {
  kind: 'delivery';
  items: { commodity: string; amount: number }[];
  machineDefId: string | null;
  /** Maszyna używana: stan i motogodziny (nowa: 100% i 0 mth). */
  machineState?: { condition: number; hours: number };
  label: string;
}

export interface ConstructionJobData {
  kind: 'construction';
  buildingId: string;
  label: string;
}

export interface Loan {
  id: string;
  kind: 'working' | 'investment';
  principal: number;
  /** Pozostały kapitał do spłaty. */
  balance: number;
  ratePerYear: number;
  months: number;
  monthsLeft: number;
  /** Rata miesięczna (annuitet). */
  payment: number;
  startTick: Tick;
}

/** Wniosek o dopłaty na dany rok. */
export interface SubsidyClaim {
  year: number;
  appliedTick: Tick;
  parcels: string[];
  advancePaid: number;
  finalPaid: boolean;
}

export interface Farmer {
  id: string;
  name: string;
  /** expander – dokupuje ziemię; steady – gospodaruje; retiring – wyprzedaje i wydzierżawia. */
  style: 'expander' | 'steady' | 'retiring';
  /** Siła finansowa (mnożnik ofert w przetargach). */
  strength: number;
}

export interface Tender {
  id: string;
  parcelId: string;
  startPrice: number;
  openTick: Tick;
  deadlineTick: Tick;
  /** Oferta gracza (zł) i wpłacone wadium. */
  playerBid: number | null;
  deposit: number;
}

/** Pole scalone: działki uprawiane jednym przejazdem. */
export interface FieldGroup {
  id: string;
  parcels: string[];
  /** Do tej chwili trwa procedura geodezyjna – pole jeszcze nie działa jako całość. */
  readyTick: Tick;
}

export interface VillageState {
  farmers: Farmer[];
  tenders: Tender[];
  nextTenderTick: Tick;
  groups: Record<string, FieldGroup>;
}

export interface FinanceState {
  loans: Loan[];
  claims: SubsidyClaim[];
}

/** Pracownik (zatrudniony albo kandydat z rynku pracy). */
export interface Worker {
  id: string;
  name: string;
  role: 'driver' | 'animals';
  /** Szybkość / wydajność (1 = przeciętnie). */
  skill: number;
  /** Mnożnik awaryjności maszyn (mniej = staranniej). */
  care: number;
  contract: 'permanent' | 'seasonal';
  /** Stała: pensja zł/mies.; sezonowa: dniówka zł/dzień. */
  wage: number;
  /** Sezonowa: liczba dni umowy (kandydat) / koniec umowy (zatrudniony). */
  days: number;
  hiredTick: Tick | null;
  untilTick: Tick | null;
}

export interface WorkersState {
  staff: Worker[];
  candidates: Worker[];
  nextRefreshDay: number;
}

/** Partia tuczników zakupiona razem (rośnie razem). */
export interface PigBatch {
  id: string;
  count: number;
  weightKg: number;
  boughtTick: Tick;
  readyNotified: boolean;
}

export interface AnimalGroup {
  count: number;
  health: number; // 0–100
  /** Najedzenie z ostatniej doby (0–1). */
  fed: number;
  /** Tylko tuczniki: partie o różnej masie. */
  batches?: PigBatch[];
}

export interface AnimalsState {
  groups: Record<string, AnimalGroup>;
  /** Produkty czekające na odbiór (mleko l, jaja szt.). */
  pending: Record<string, number>;
  /** Dzień ostatniego odbioru produktu. */
  lastCollect: Record<string, number>;
  /** Płody, których gracz nie chce skarmiać. */
  feedBlocked: string[];
  /** Zużycie pasz z ostatniej doby (do panelu). */
  lastFeed: Record<string, number>;
}

/** Budynek na placu siedliska: pozycja w komórkach siatki, obrót o 90° zamienia w ↔ h. */
export interface BuildingInstance {
  id: string;
  defId: string;
  c: number;
  r: number;
  rot: 0 | 1;
  status: 'building' | 'ready';
  /** Zadanie budowy (do anulowania / przyspieszenia). */
  jobId: string | null;
  placedTick: Tick;
  /** Zapłacona cena (do zwrotu przy anulowaniu budowy). */
  paid: number;
  /** Przetwórnia wstrzymana przez gracza. */
  paused?: boolean;
  /** Wybrany surowiec przetwórni (brak = dowolny z listy, najtańszy dostępny). */
  input?: string;
}

export interface Job {
  id: string;
  createdTick: Tick;
  start: Tick;
  end: Tick;
  phases: JobPhase[];
  data: FieldJobData | DeliveryJobData | ConstructionJobData;
  /** Czy skutek pracy (np. zasiew) został już naniesiony na działkę. */
  effectApplied?: boolean;
}

export type LedgerCategory =
  | 'sale'
  | 'purchase-materials'
  | 'purchase-machine'
  | 'machine-sell'
  | 'building'
  | 'maintenance'
  | 'animals'
  | 'wages'
  | 'loan'
  | 'loan-payment'
  | 'subsidy'
  | 'soil-test'
  | 'tender'
  | 'processing'
  | 'shop'
  | 'consolidation'
  | 'land-buy'
  | 'land-sell'
  | 'repair'
  | 'speedup'
  | 'fuel'
  | 'start'
  | 'interest'
  | 'tax'
  | 'rent'
  | 'other';

export interface LedgerEntry {
  tick: Tick;
  amount: number; // + przychód, − koszt
  category: LedgerCategory;
  note: string;
}

export interface LogEntry {
  tick: Tick;
  text: string;
  kind: 'info' | 'good' | 'bad';
}

export interface Weather {
  dayIndex: number;
  tempC: number;
  rain: boolean;
  kind: 'sunny' | 'cloudy' | 'rain' | 'snow' | 'fog' | 'storm';
}

export interface GameState {
  schemaVersion: number;
  meta: {
    farmName: string;
    mode: 'normal' | 'god';
    difficulty: Difficulty;
    seed: number;
    worldId: string;
    startTick: Tick;
  };
  clock: { tick: Tick; speed: Speed };
  rng: RngState;
  nextId: number;
  cash: number;
  ledger: LedgerEntry[];
  inventory: Record<string, number>;
  parcels: Record<string, ParcelState>;
  machines: Record<string, MachineInstance>;
  jobs: Job[];
  market: {
    prices: Record<string, number>;
    /** Historia cen dziennych: [dayIndex, cena]. Ograniczona do 2 lat. */
    history: Record<string, [number, number][]>;
  };
  weather: Weather;
  /** Rzeczywista pogoda na kolejne dni (źródło prognozy; gracz widzi ją z błędem). */
  weatherAhead: Weather[];
  /** Giełda maszyn używanych. */
  usedMachines: UsedListing[];
  /** Budynki siedliska (plac z siatką budowy). */
  buildings: BuildingInstance[];
  /** Zwierzęta gospodarskie. */
  animals: AnimalsState;
  /** Pracownicy i rynek pracy. */
  workers: WorkersState;
  /** Kredyty i wnioski o dopłaty. */
  finance: FinanceState;
  /** Sąsiedzi, przetargi KOWR, pola scalone. */
  village: VillageState;
  /** Doświadczenie gospodarza i wykupione umiejętności. */
  skills: { xp: number; perks: string[]; notified?: number };
  economy: {
    /** Indeks cen ziemi (1 = poziom startowy) i jego historia [dayIndex, indeks]. */
    landIndex: number;
    landHistory: [number, number][];
    /** Dzienne migawki: [dayIndex, gotówka, majątek netto]. */
    daily: [number, number, number][];
  };
  log: LogEntry[];
  /** Krok samouczka (0…n) albo null – ukończony / pominięty. */
  tutorial: number | null;
  settings: { theme: 'yellow' | 'green' | 'red' | 'blue'; nameSet: 'real' | 'fictional' };
}

export type SoilClassT = SoilClass;
