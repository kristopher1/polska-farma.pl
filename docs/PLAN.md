# Polska Farma — Faza 0: analiza i plan

Stan: **do akceptacji**. Data: 2026-12-17. Dokument żywy: po akceptacji zmiany w planie
oznaczam w sekcji „Zmiany planu” na końcu.

---

## 1. Analiza materiałów wejściowych (`startFiles/`)

### 1.1 `start_dworzyska.geojson`

- 3 poligony działek + punkt budynku, CRS EPSG:2180.
- **Kolejność osi: `[E, N]`** (konwencja GIS: x = wschód, y = północ).
  Uwaga: w specyfikacji „X 791565.78, Y 349118.02” to też E/N, a w polskiej geodezji
  X oznacza północ. W kodzie używam wyłącznie nazw `e`/`n`, żeby uniknąć pomyłek.
- Powierzchnie policzone z geometrii zgadzają się co do 0,0001 ha z `area_ha`
  (227: 0,6039; 234: 0,1574; 240: 0,1351).
- Kształt: bardzo wąskie pasy. 227 ma ok. 455 m długości przy szerokości ok. 13 m,
  234 ok. 7 m, a 240 ok. 6 m. Dłuższy bok jest skierowany na WNW–ESE (ok. 170°/350°).
  Wniosek dla rozgrywki: siewnik 2,5 m robi na 240 tylko 2–3 przejazdy, a nawroty
  zajmują dużą część czasu pracy. Model czasu pracy musi to uwzględniać.
  To dobrze oddaje polską szachownicę pól i daje naturalną zachętę do scalania.

### 1.2 Pliki GML z WFS EGiB (`ms_dzialki*.gml`, `ms_budynki*.gml`)

- Źródło: `mapy.geoportal.gov.pl/wss/service/PZGIK/EGIB/WFS/UslugaZbiorcza`, warstwy
  `ms:dzialki` i `ms:budynki`, GML 3.2.
- **Kolejność osi w `posList`: `N E`** (odwrotnie niż w GeoJSON). Importer musi to zamieniać.
- Zapytanie objęło prostokąt ok. 10 × 13 km. Pobrano 14 627 rekordów działek
  (14 419 unikalnych, **208 duplikatów** między stronami) i 5 648 budynków.
- ⚠️ **Brak obrębu Dworzyska (060604_5.0002) wśród działek.** Potwierdzone własnym zapytaniem:
  usługa zbiorcza w ogóle nie wydaje działek tego obrębu (prostokąt wokół siedliska zwraca tylko
  Latyczów). **Źródłem działek Dworzysk będzie ULDK** (GetRegionById → granica obrębu 352,7 ha;
  GetParcelById / GetParcelByXY → działki). Sąsiednie obręby z plików GML.
  Pierwotnie: Są obręby sąsiednie,
  m.in. Latyczów (060605_2.0009, gm. Krasnystaw), Topola, Orłów, Surhów.
  Najbliższa działka leży 171 m od budynku startowego. Duplikaty przy stronicowaniu
  wskazują, że serwer nie stronicuje stabilnie i **część rekordów została pominięta**.
  Danych trzeba więc pobrać ponownie, zawężając zapytanie do obrębu.
- ✅ Budynki Dworzysk **są** (35 obiektów). Budynek startowy w EGiB to
  `060604_5.0002.2_BUD`: 121 m², środek 3 m od podanego punktu. Użyjemy jego obrysu.
- ⚠️ Atrybuty `POLE_EWIDENCYJNE`, `KLASOUZYTKI_EGIB` i `GRUPA_REJESTROWA` są **puste**
  (0/1000 w próbce). Usługa zbiorcza nie podaje ani klasy gleby, ani użytku.
  Te dane trzeba wziąć z innego źródła (BDOT10k) albo oznaczyć jako szacunkowe.
- Latyczów należy do gminy Krasnystaw (060605_2), a nie do Izbicy. Nie przeszkadza
  to w niczym, bo regiony definiujemy per obręb, a nie per gmina.

### 1.3 Prototyp `PolskaFarma.html` (v2.1, ok. 2,3 tys. linii JS + 2 zdjęcia lotnicze w base64)

**Mechaniki do przeniesienia:**

- kreator gry (nick, tryb normalny 15 000 zł / tryb boga 5 mln zł, ciągnik startowy
  Ursus C-330 lub Władimirec T-25, zestaw startowy: pług 2-skibowy, brona 2,8 m,
  siewnik 2,5 m, rozsiewacz, opryskiwacz 600 l, przyczepa 4 t, Bizon Super Z056);
- podczepianie maszyn i kontrola wymaganej mocy KM;
- wysyłanie zestawu na pole: dojazd, praca, powrót; płatne przyspieszenie (70 zł/min);
- łańcuch łąkowy: koszenie → przetrząsanie → zgrabianie → kostki lub bele →
  zbiór (bele tylko z TUR-em) → owijanie;
- sklep z dostawą (5 min), magazyn, skup, naprawy, krowy i kury, motywy kolorystyczne,
  odsetki, eksport/import JSON, zapis do pliku (File System Access API).
- Katalog ok. 150 pozycji z prawdziwymi markami (Ursus, Zetor, Bizon, Sipma, Unia,
  Pronar, Metal-Fach…). Jest dobrym punktem wyjścia do `data/machines.json`.

**Błędy i problemy (wszystkie do naprawy w nowej wersji):**

| #   | Problem                                                                                                                                             | Gdzie                                             |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| 1   | Siew przez maszynę zawsze ustawia pszenicę; wybór uprawy działa tylko w „szybkiej” ścieżce bez maszyny                                              | `finishMissionById`                               |
| 2   | Dwie równoległe ścieżki prac: `work()` (natychmiast, bez maszyny, nawóz płacony gotówką) i `startMission()` (maszyna, nawóz z magazynu)             | `work`, `startMission`                            |
| 3   | Siew nie zużywa nasion; nawożenie zużywa stałe 0,2 t niezależnie od areału; oprysk stałe 0,15                                                       | jw.                                               |
| 4   | Plon stały 3,2 t/ha × mnożnik gleby, bez wpływu zabiegów, pogody i uprawy                                                                           | jw.                                               |
| 5   | Trzy niespójne tabele cen (np. jęczmień 780 albo 720), ceny stałe                                                                                   | `sellPrices`, `offerHarvestDestination`, `market` |
| 6   | Niespójne klucze towarów: `grain`/`wheat`, `rape`/`canola`, zdublowane `barley` w `initial`                                                         | `initial`, `cropKey`, `applyGodMode`              |
| 7   | Zdublowane maszyny o tej samej nazwie i innych cenach (Krone Comprima V 150, McHale V660, Kuhn FC 313); scalanie po nazwie gubi jedną z nich        | katalog, `mergeMachinesFromInitial`               |
| 8   | Maszyny wskazywane indeksem tablicy (`tractorIdx`): zmiana katalogu psuje zapisy                                                                    | całość                                            |
| 9   | Parametry maszyn (szerokość, KM, klasa wieku, zbiornik) zgadywane regexem po nazwie                                                                 | `enrichMachine`                                   |
| 10  | Misje i zamówienia (`activeMissions`, `window.pendingOrders`) **poza zapisem**: po odświeżeniu znikają, a pieniądze za zamówioną maszynę przepadają | `placeShopOrder`                                  |
| 11  | Dwa niezależne zegary: czas rzeczywisty (`Date.now`) dla prac i dostaw oraz ręczne przewijanie dni dla wzrostu                                      | `tickMissions`, `tickOneDay`                      |
| 12  | Wzrost niezależny od pory roku (pszenica dojrzewa w 5–6 dni, także w styczniu); miesiące mają po 30 dni                                             | `tickOneDay`                                      |
| 13  | Odsetki „% dziennie” składane codziennie (przy 1% to ok. ×37 rocznie)                                                                               | `setInterestRate`                                 |
| 14  | „Pomiń nawożenie” **zwiększa** postęp wzrostu, czyli pominięcie jest nagradzane                                                                     | `skipFieldStage`                                  |
| 15  | Owijanie bel bierze bele z magazynu, ale wysyła maszynę na pole; „zbiór bel” sprawdza TUR gdziekolwiek w garażu                                     | `finishMissionById`                               |
| 16  | `Math.random` wszędzie: symulacja niedeterministyczna, nietestowalna                                                                                | całość                                            |
| 17  | Działki na mapie to prostokąty w % na zdjęciu lotniczym; `buyField()` tworzy pole „z powietrza”                                                     | `mapPage`, `buyField`                             |
| 18  | Pełny re-render `innerHTML` i globalne `onclick`; logika przemieszana z UI                                                                          | całość                                            |

Wbudowanych zdjęć lotniczych (`MAP_DWORZYSKA`, `MAP_LATYCZOW`) **nie przenoszę**:
nie znam ich licencji ani źródła, a nowa mapa ma być stylizowana i generowana z danych wektorowych.

---

## 2. Architektura

### 2.1 Zasady

1. `src/core` to czysta symulacja: zero DOM, zero `Date.now`, zero `Math.random`.
   Wejście to komendy, wyjście to zdarzenia i nowy stan. Działa w Node, więc testy idą w Vitest bez przeglądarki.
2. **Jeden zegar**: `tick = 10 min gry`. Wszystko, co trwa (prace, dojazdy, dostawy,
   budowy, wzrost), liczy się w tickach gry. Płatne przyspieszenie i przewijanie dni to
   po prostu wiele ticków naraz.
3. Stan gry to jeden obiekt JSON (`GameState`) z `schemaVersion`. Kolejka zadań, zamówienia,
   ziarno RNG i historia cen są **w stanie**.
4. Renderer (Pixi), UI (Preact) i dźwięk tylko **słuchają zdarzeń** i czytają stan.
   Wysyłają wyłącznie komendy.
5. Balans i katalogi są w `/data/*.json`, walidowane schematem (zod) przy starcie i w testach.

### 2.2 Przepływ

```
UI / skróty / mysz ──► Command ──► core.dispatch(state, cmd)
                                      │ walidacja (CommandResult: ok | błąd po polsku)
                                      ▼
                         mutacja stanu + DomainEvent[] ──► EventBus
                                                             ├─► Renderer (Pixi): animacje, tekstury pól
                                                             ├─► UI (Preact): panele, toasty, liczniki
                                                             ├─► Audio (Web Audio)
                                                             └─► AutoSave (debounce)
GameLoop (requestAnimationFrame) ──► core.advance(state, ticks) ──► zdarzenia jw.
```

`GameLoop` zamienia czas rzeczywisty na ticki według prędkości (pauza / ×1 / ×3 / ×10).
Renderer interpoluje pozycje maszyn między tickami, żeby ruch był płynny.

### 2.3 Struktura katalogów

```
/
├─ data/                       # katalogi i balans (JSON, edytowalne bez kodu)
│  ├─ crops.json  machines.json  buildings.json  animals.json
│  ├─ jobs.json  market.json  weather.json  events.json  balance.json
│  └─ names/real.json  names/fictional.json   # nakładki nazw marek i modeli
├─ public/
│  └─ worlds/dworzyska.json    # wynik importu geo (lub wersja tymczasowa)
├─ src/
│  ├─ core/                    # SYMULACJA (bez DOM)
│  │  ├─ state/                # GameState, typy encji, newGame()
│  │  ├─ time/                 # zegar, kalendarz, pory roku
│  │  ├─ rng/                  # PRNG z ziarnem (mulberry32/sfc32), stan w GameState
│  │  ├─ commands/             # BuyParcelCommand, DispatchJobCommand, SellCommand…
│  │  ├─ events/               # typy DomainEvent + EventBus
│  │  ├─ systems/              # crops, jobs, market, land, weather, finance, shop…
│  │  ├─ content/              # typy katalogów + walidacja (zod)
│  │  ├─ migrations/           # v0_prototype_to_v1.ts, v1_to_v2.ts…
│  │  └─ index.ts              # dispatch(), advance()
│  ├─ data-access/             # interfejsy + implementacje repozytoriów
│  │  ├─ SaveRepository.ts  LocalStorageSaveRepository.ts  FileSaveRepository.ts
│  │  ├─ WorldRepository.ts  ContentRepository.ts
│  │  └─ factory.ts            # JEDYNE miejsce wyboru implementacji
│  ├─ render/                  # PixiJS: mapa, warstwy, maszyny, pogoda, cząsteczki
│  │  ├─ atlas/                # proceduralne generowanie tekstur i ikon → atlas
│  │  └─ …
│  ├─ ui/                      # Preact: HUD, panele, modale, karta działki, wykresy
│  ├─ audio/                   # Web Audio: proceduralne SFX, mapowanie zdarzeń na dźwięki
│  ├─ app/                     # GameLoop, bootstrap, skróty klawiszowe
│  └─ main.ts
├─ electron/                   # main.ts, preload.ts (IPC zapisu do %APPDATA%)
├─ tools/import-geo/           # Node + TS: GML/GPKG/SHP/GeoJSON → worlds/*.json
├─ geodata/                    # surowe dane (git-ignored), wejście trybu offline
├─ tests/                      # Vitest: core + importer (na małych fixturach)
├─ build/icon.png|ico          # ikona generowana skryptem
├─ .github/workflows/release-win.yml
└─ README.md  docs/PLAN.md
```

### 2.4 Biblioteki

| Cel              | Wybór                                                                          | Dlaczego                                                         |
| ---------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| Build            | Vite 6, TypeScript strict                                                      | wymagane                                                         |
| Render           | PixiJS v8                                                                      | WebGL/WebGPU, batching, `Graphics` + `RenderTexture`, cząsteczki |
| UI               | **Preact** + `@preact/signals`                                                 | lekki, komponenty, sygnały pasują do stanu reaktywnego           |
| Walidacja danych | zod                                                                            | schematy katalogów i zapisów, czytelne błędy                     |
| Kompresja zapisu | lz-string                                                                      | wymagane                                                         |
| Wykresy          | własny lekki SVG (ceny, finanse)                                               | bez ciężkich zależności                                          |
| Geo (importer)   | proj4, fast-xml-parser (strumieniowo dla dużych GML), shapefile, sql.js (GPKG) | wszystkie działają w Node bez GDAL                               |
| Testy, jakość    | Vitest, ESLint (typescript-eslint), Prettier                                   | wymagane                                                         |
| Desktop          | Electron + electron-builder (NSIS + portable)                                  | wymagane                                                         |

---

## 3. Model danych (szkic typów)

```ts
// ── czas ──
export type Tick = number; // 1 tick = 10 min gry
export const TICKS_PER_DAY = 144; // kalendarz rzeczywisty: 365 dni, prawdziwe długości miesięcy
export const REAL_MS_PER_TICK_X1 = 600_000 / TICKS_PER_DAY; // ≈ 4,17 s przy ×1
export interface GameDate {
  year: number;
  month: number;
  day: number;
  minute: number;
}

// ── stan gry ──
export interface GameState {
  schemaVersion: number; // np. 1
  meta: {
    id: string;
    farmName: string;
    mode: 'normal' | 'god' | 'sandbox';
    difficulty: 'easy' | 'normal' | 'hard';
    createdAt: string;
    contentVersion: string;
  };
  clock: { tick: Tick; speed: 0 | 1 | 3 | 10 | 30 | 100 }; // ×1: doba gry = 10 min realnych
  rng: { seed: number; state: [number, number, number, number] };
  worldId: string; // 'dworzyska'
  finance: { cash: number; ledger: LedgerEntry[]; loans: Loan[] };
  parcels: Record<ParcelId, ParcelState>; // tylko dynamiczna część; geometria w World
  machines: Record<MachineId, MachineInstance>;
  hitches: Record<MachineId, MachineId>; // ciągnik → podczepiona maszyna
  inventory: Record<CommodityId, number>; // t, kg, l, szt. (jednostka w katalogu)
  storage: StorageCapacity;
  jobs: Job[]; // kolejka: prace, dojazdy, dostawy, budowy
  orders: ShopOrder[];
  market: { prices: Record<CommodityId, PricePoint[]>; landIndex: number };
  landMarket: { listings: LandListing[] };
  weather: { today: WeatherState; forecast: WeatherState[] };
  buildings: BuildingInstance[];
  animals: AnimalGroup[]; // etap 2
  log: LogEntry[]; // historia zdarzeń (ograniczona)
  tutorial: { step: string; done: boolean };
  settings: { theme: 'yellow' | 'green' | 'red' | 'blue'; nameSet: 'real' | 'fictional' };
}

export type ParcelId = string; // '060604_5.0002.227'
export interface ParcelState {
  owner: 'player' | { npc: string } | 'state';
  lease?: { tenant: 'player'; pricePerYear: number; untilTick: Tick };
  landUse: 'arable' | 'meadow' | 'forest' | 'built' | 'water' | 'other';
  soil: { klass: SoilClass; source: 'egib' | 'bdot' | 'estimated'; ph: number; nutrients: number };
  crop: CropStage | null; // uprawa + faza
  fieldOps: FieldOpRecord[]; // zabiegi w bieżącym sezonie (do plonu)
  surface: SurfaceState; // bruzdy / uprawione / zasiane / pokos / wały / bele
  progressMask?: string; // RLE pasów wykonanych (do tekstury i wznawiania)
}
export type SoilClass = 'I' | 'II' | 'IIIa' | 'IIIb' | 'IVa' | 'IVb' | 'V' | 'VI';
export interface CropStage {
  cropId: CropId;
  sownTick: Tick;
  stage: number;
  health: number;
  yieldPotential: number;
} // t/ha, modyfikowany przez zdarzenia

// ── zadania (prace, dojazdy, dostawy, budowy) ──
export interface Job {
  id: string;
  kind: 'fieldwork' | 'delivery' | 'construction' | 'transport';
  createdTick: Tick;
  startTick: Tick;
  endTick: Tick;
  phases: JobPhase[]; // np. dojazd → praca (pasy) → powrót
  data: FieldworkJob | DeliveryJob | ConstructionJob;
  status: 'queued' | 'running' | 'done' | 'cancelled';
}
export interface JobPhase {
  type: 'travel' | 'work' | 'unload' | 'return';
  startTick: Tick;
  endTick: Tick;
  path?: RouteRef;
}
export interface FieldworkJob {
  parcelIds: ParcelId[];
  operation: OperationId;
  tractorId: MachineId;
  implementId?: MachineId;
  cropId?: CropId;
  inputs: { commodity: CommodityId; amount: number }[]; // zarezerwowane przy starcie
  passes: number;
  laneOrder: number[];
}

// ── katalogi (data/*.json) ──
export interface MachineDef {
  id: string; // 'ursus-c330' — stały, niezależny od nazwy
  nameKey: string; // klucz w names/*.json → marka + model
  category:
    | 'tractor'
    | 'plough'
    | 'disc'
    | 'cultivator'
    | 'seeder'
    | 'spreader'
    | 'sprayer'
    | 'combine'
    | 'mower'
    | 'tedder'
    | 'rake'
    | 'baler'
    | 'wrapper'
    | 'trailer'
    | 'loader'
    | 'other';
  tier: 'pl-classic' | 'eastern' | 'western-old' | 'western-new';
  powerHp?: number;
  requiredHp?: number;
  workWidthM?: number;
  workSpeedKmh?: number;
  roadSpeedKmh?: number;
  capacity?: { amount: number; unit: 't' | 'kg' | 'l' | 'bales' };
  ageClass: 'old' | 'mid' | 'new';
  fuelLph?: number;
  price: number;
  operations: OperationId[]; // jakie prace umie (np. 'plough', 'sow')
  needsLoader?: boolean;
  producesBale?: 'square' | 'round';
  unlock?: { year?: number; level?: number };
  icon: string; // id sprite'a w atlasie
}
export interface MachineInstance {
  defId: string;
  id: MachineId;
  condition: number;
  hours: number;
  boughtTick: Tick;
  location: 'garage' | { parcelId: ParcelId } | 'enroute';
}

export interface CropDef {
  id: CropId;
  name: string;
  commodity: CommodityId;
  sowWindow: [MonthDay, MonthDay];
  harvestWindow: [MonthDay, MonthDay];
  stages: { name: string; gdd: number }[]; // stopniodni, a nie stałe dni
  baseYieldTph: number;
  seedKgPerHa: number;
  fertKgPerHa: number;
  sprayLPerHa: number;
  soilFactor: Record<SoilClass, number>;
  winter: boolean;
}
```

---

## 4. Pipeline danych mapy (`tools/import-geo`)

```
npm run geo:import -- --obreb 060604_5.0002 --buffer 300 [--online|--offline ./geodata]
```

1. **Pobranie (tryb online):**
   - granica obrębu: WFS EGiB (`ms:obreby`, jeśli serwis ją wystawia) albo otoczka wypukła działek obrębu z buforem;
   - działki: WFS EGiB zapytaniem po **ID obrębu** (filtr `ID_DZIALKI LIKE '060604_5.0002.%'`)
     plus osobne zapytanie o bufor 300 m po bbox, dzielony na kafle ok. 500 m.
     Stronicowanie z deduplikacją po `ID_DZIALKI` i kontrolą liczebności (lekcja z obecnych plików);
   - uzupełnianie pojedynczych braków: ULDK `GetParcelById`;
   - BDOT10k (paczka powiatowa .gpkg albo WFS): drogi (SKDR/SKJZ), cieki i rowy (SWRS/SWKN/SWRM),
     wody (PTWP), lasy (PTLZ), uprawy i łąki (PTTR), zabudowa (PTZB), budynki (BUBD).
2. **Tryb offline:** to samo z plików w `/geodata`, rozpoznawanych po rozszerzeniu i nazwie warstwy.
   Obecne `ms_*.gml` od razu trafiają do testów importera jako fixtury.
3. **Przeliczenie współrzędnych:** zamiana osi GML (`N E` → `E N`), potem lokalne metry względem
   środka obrębu: `x = E − E0`, `y = −(N − N0)` (oś Y ekranu w dół). WGS84 (proj4) tylko do wyświetlania.
4. **Geometria:** powierzchnia liczona **przed** uproszczeniem; Douglas–Peucker z tolerancją
   0,2 m (pasy mają 6 m szerokości, więc większa tolerancja zniekształci kształt);
   kierunek dłuższego boku z minimalnego prostokąta otaczającego; sąsiedztwo działek
   (wspólne krawędzie) potrzebne do scalania.
5. **Graf dróg:** węzły na skrzyżowaniach i końcach linii BDOT10k, krawędzie z długością i klasą.
   Każda działka dostaje „wjazd”: najbliższy punkt grafu od krótszego boku.
   Gdy działka nie ma drogi w pobliżu (częste przy pasach), dojazd po miedzy:
   odcinek prosty, jawnie oznaczony `access: 'balk'`.
6. **Atrybuty działki:** `id`, `numer`, poligon, `areaHa`, `landUse` (z przecięcia z PTTR/PTLZ/PTZB/PTWP),
   `soil` (patrz pytanie 4), `longAxisDeg`, `neighbors[]`, `access`.
7. **Wynik:** `public/worlds/dworzyska.json` (geometria zaokrąglona do 0,1 m), plus `meta` ze
   źródłami, datą pobrania i wersją importera. **Bez danych osobowych** (usługa ich nie podaje, a importer
   i tak przepuszcza tylko listę dozwolonych pól).
8. **Fallback:** dopóki nie ma pełnych danych Dworzysk, generator tworzy z `start_dworzyska.geojson`
   sąsiednie pasy w tym samym kierunku i o podobnej szerokości (6–25 m), z flagą
   `synthetic: true`. Na mapie są kreskowane, a karta działki ma dopisek „tymczasowa”.
   Budynek startowy bierzemy już teraz z prawdziwego obrysu `060604_5.0002.2_BUD`.

Stopka w grze: „Dane: GUGiK (geoportal.gov.pl), BDOT10k, EGiB”.

---

## 5. Grafika, animacje, dźwięk

- **Styl:** stylizowany wektor z proceduralnymi teksturami (nie pixel-art). Prawdziwe kształty
  działek przy płynnym zoomie wyglądają w wektorze czyściej. Ikony maszyn, budynków, upraw
  i zwierząt rysuję w kodzie (canvas 2D lub SVG) i składam w atlas przy starcie,
  z cache'em w IndexedDB.
- **Paleta:** jedna, z wariantami pór roku: wiosna (świeża zieleń), lato (złoto zbóż),
  jesień (brąz roli), zima (biel). Kolory warstw informacyjnych są niezależne od motywu UI.
- **Pole:** poligon wypełniony teksturą stanu (ściernisko, bruzdy, uprawione, zasiane, wschody,
  fazy 1–5, dojrzałe, pokos, wały, bele), nakładaną maską pasów wzdłuż dłuższego boku.
  Za maszyną pas zmienia teksturę na bieżąco (`progressMask`).
- **Maszyny:** sprite'y z kilku klatek (koła, dym z rury). Jadą po grafie dróg, a na polu
  wahadłowo pasami. Kombajn rozładowuje się na przyczepę; prasa „wypluwa” bele;
  owijarka obraca belę (tween).
- **Budowa:** plac → rusztowanie → budynek (3 sprite'y + cząsteczki pyłu).
- **Dzień i noc:** filtr koloru całej sceny według godziny gry; nocą zapalają się okna budynków (sprite'y emisyjne).
- **Pogoda:** cząsteczki (deszcz, śnieg), nakładka mgły, błyski burzy, wiatr przechylający cząsteczki i trawę.
- **UI:** monety lecące do licznika, pływające teksty (+1 240 zł), tween liczników, panele
  i modale z animacją CSS, toasty, tooltipy, podświetlenie pod kursorem.
- **Wydajność:** statyczne warstwy (granice, drogi, las) wypiekane do `RenderTexture` w kaflach
  512 m; culling kafli poza widokiem; poziomy szczegółowości (LOD): z daleka pole to jednolity
  kolor, z bliska tekstura i pasy; maszyny batchowane z jednego atlasu.
- **Dźwięk:** Web Audio z proceduralnymi efektami (silnik, kliknięcia, monety, deszcz, burza)
  i mapą `zdarzenie → dźwięk`. Każdy efekt można podmienić na plik w `public/audio/`.

---

## 6. Modele symulacji (kluczowe wzory; dokładne liczby w `data/`)

- **Czas pracy:** `ha/h = szerokość[m] × prędkość[km/h] × sprawność / 10`. Do tego nawroty:
  `liczba_pasów × czas_nawrotu`, gdzie `liczba_pasów = ceil(szerokość_działki / szerokość_robocza)`.
  Przy wąskich pasach nawroty mają duży udział, co w naturalny sposób nagradza scalanie.
  Dojazd: `odległość_po_grafie / prędkość_drogowa` ciągnika, ograniczona maszyną (np. kombajn Bizon).
- **Wymagana moc:** `requiredHp` maszyny ≤ `powerHp` ciągnika. Zapas mocy daje premię do prędkości roboczej (do +15%).
- **Wzrost:** stopniodni (GDD) z temperatury dnia (pogoda wg miesiąca). Uprawy ozime
  przechodzą spoczynek zimowy. Siew poza oknem daje karę do potencjału plonu.
- **Plon:** `bazowy[t/ha] × gleba[klasa] × zabiegi(nawożenie, oprysk, terminowość) × pogoda_sezonu ×
zdrowie × N(1; 0,05)` z RNG z ziarnem. Brak nawożenia lub oprysku obniża plon, a nigdy go nie podnosi.
- **Ceny skupu:** dla każdego towaru błądzenie losowe powracające do średniej + składnik sezonowy
  (spadek w żniwa) + losowe szoki. Historia dzienna z 2 lat do wykresu.
- **Ceny ziemi:** `bazowa[zł/ha] × klasa_gleby × współczynnik_powierzchni × dojazd × indeks_rynku`.
  Działki sąsiadujące z polami gracza są częściej wystawiane (zachęta do scalania).
- **Materiały:** siew zużywa nasiona (kg/ha), nawożenie nawóz (kg/ha), oprysk środek (l/ha).
  Bez materiału w magazynie komenda się nie wykona, a komunikat powie, czego i ile brakuje.

---

## 7. Kamienie milowe

Każdy kończy się tak: `npm run dev` działa, `npm test` i `npm run lint` przechodzą, a ja
piszę krótkie podsumowanie (co zrobione, co zostało, jak przetestować).

### M1 — Pionowy przekrój (zaakceptowany zakres pierwszego kamienia)

M1 = skrócone M0 + M1 + M2 + M3 poniżej: szkielet, minimalny rdzeń, mapa Dworzysk (działki z ULDK +
budynki EGiB + drogi BDOT10k), jeden ciągnik z zestawem, cykl orka → siew → zbiór → skup, zapis,
testy rdzenia, wirtualny host Apache `local.farmsimulator.pl`. Kolejne kamienie rozwijają wszerz
(numeracja poniżej przesunie się po zamknięciu M1).

### M0 — Szkielet projektu

- **Zakres:** Vite + TS strict + Pixi + Preact + Vitest + ESLint + Prettier; pusta scena Pixi
  z HUD-em; motywy kolorystyczne; `git init`; README (szkic).
- **Akceptacja:** `npm run dev` pokazuje ciemny ekran z siatką i paskiem górnym; test-przykład przechodzi; lint czysty.

### M1 — Rdzeń symulacji (bez grafiki)

- **Zakres:** zegar i kalendarz, pory roku, RNG z ziarnem, `GameState` + `newGame()`, komendy i zdarzenia,
  kolejka zadań, katalogi `crops/machines/jobs/market/balance.json` (pierwszy rzut, z naprawionymi
  duplikatami), wzrost, plon, ceny, finanse, `LocalStorageSaveRepository` (lz-string, sloty, autozapis,
  eksport/import), migracja `v0_prototype → v1`.
- **Akceptacja:** testy: wzrost wg pory roku, plon zależny od gleby i zabiegów, determinizm
  (to samo ziarno daje ten sam wynik), kolejka zadań przetrwa serializację, import zapisu z prototypu.
- **Do zobaczenia:** panel debug w przeglądarce (stan JSON, przyciski komend, przewijanie dni).

### M2 — Mapa Dworzysk

- **Zakres:** `tools/import-geo` (offline: GML z `startFiles/`, GeoJSON startowy; online, jeśli
  się zgodzisz); `public/worlds/dworzyska.json` (prawdziwe dane albo fallback z oznaczeniem);
  renderer: działki, drogi, budynki, las, woda, zoom i przesuwanie, minimapa, warstwy
  (własność / gleba / uprawy / stan prac / ceny ziemi), podświetlenie, karta działki.
- **Akceptacja:** kamera startuje na siedlisku; widać 227/234/240 z poprawnymi powierzchniami;
  60 FPS przy całym obrębie (pomiar w devtools); testy importera (zamiana osi, powierzchnia,
  kierunek, deduplikacja).

### M3 — Pierwsza grywalna pętla

- **Zakres:** kreator nowej gry (nick, tryb, C-330 lub drugi ciągnik + sprzęt startowy); garaż
  w budynku startowym; podczepianie; wysyłanie zestawu (komenda → zadanie); animacja dojazdu
  i pracy pasami ze zmianą tekstury; orka → (talerzowanie / kultywator) → siew z wyborem uprawy
  i zużyciem nasion → nawożenie → oprysk → zbiór (silos albo sprzedaż); magazyn; skup;
  prędkości i przewijanie dni.
- **Akceptacja:** pełny sezon pszenicy na działce 227 od zera do sprzedaży, bez konsoli;
  odświeżenie strony w trakcie pracy wznawia pracę w tym samym miejscu.

### M4 — Ekonomia Etapu 1

- **Zakres:** rynek ziemi (kupno, sprzedaż, dzierżawa, oferty sąsiadów); wszystkie uprawy
  (pszenica, jęczmień, żyto, rzepak, kukurydza, buraki, ziemniaki, trawa); łańcuch łąkowy
  z TUR-em i owijaniem; sklep z dostawą (zadania w kolejce) i płatnym przyspieszeniem; naprawy
  i stan techniczny; pulpit; finanse z wykresami; wykres cen; tryb boga.
- **Akceptacja:** testy zakupu ziemi i cen; rok gry rozegrany na ×10 bez błędów; zapis i odczyt w każdej chwili.

### M5 — Oprawa i wygoda

- **Zakres:** dzień i noc, pory roku (śnieg), pogoda cząsteczkowa, efekty UI (monety, pływające
  teksty, tweeny), dźwięk, samouczek (budynek → pole 227), menu kontekstowe (PPM), zaznaczanie wielu
  działek, przeciąganie zestawu na pole, skróty klawiszowe, ustawienia grafiki i dźwięku, poziomy trudności.
- **Akceptacja:** samouczek przeprowadza nowego gracza przez pierwszy zasiew; brak spadków poniżej 60 FPS.

### M6 — Windows (.exe)

- **Zakres:** Electron (main, preload, IPC), `FileSaveRepository` (`%APPDATA%/PolskaFarma`),
  wygenerowana ikona, electron-builder (NSIS + portable), `npm run dist:win`, workflow
  GitHub Actions (`windows-latest`, wyzwalany tagiem `v*`), semver.
- **Akceptacja:** instalator i wersja portable uruchamiają grę; zapisy lądują w `%APPDATA%`;
  workflow publikuje artefakty po tagu.

### Etapy 2–4 (zarys; Etap 2 rozpisany niżej)

Etap 2: siedlisko z siatką budowy, zwierzęta, pracownicy, paliwo i awarie, rynek używanych
maszyn, prognoza pogody. Etap 3: komasacja, NPC i przetargi, dopłaty, kredyty, płodozmian i pH,
przetwórstwo, drzewko rozwoju, nowe obręby (Latyczów ma już dane w `startFiles`). Etap 4:
`ApiSaveRepository`, konta, wspólny rynek. Architektura (komendy walidowane w core, repozytoria
za interfejsami) jest od M1 przygotowana pod przeniesienie walidacji na serwer.

### Etap 2 — plan szczegółowy (2026-12-18)

Kolejność: najpierw to, co rozszerza istniejącą pętlę polową (bez nowych widoków), potem siedlisko
(nowy widok i pojemności), na nim zwierzęta, a na końcu pracownicy, którzy spinają to w całość.

**M6 — Maszyny i pogoda** _(zrobione)_

- Paliwo: olej napędowy jako materiał z dzienną ceną; zbiornik na siedlisku (2000 l). Praca pobiera
  ON ze zbiornika, a brakującą część kupuje na stacji drożej (+15%). Anulowanie zwraca paliwo.
- Awarie: intensywność na motogodzinę zależy od wieku konstrukcji, stanu (kwadratowo) i przebiegu.
  Awaria jest losowana przy wysyłce (RNG gry) i ujawnia się w trakcie pracy: przestój 2–10 h,
  koszt naprawy i utrata stanu. Zestaw stoi na polu, a ryzyko widać w oknie wysyłki.
- Prognoza pogody na 7 dni: kolejka prawdziwej pogody, którą gracz widzi z błędem rosnącym
  z odległością. Szum prognozy nie zużywa RNG gry. Pulpit ostrzega, gdy pokos zmoknie.
- Giełda maszyn używanych: oferty pojawiają się i wygasają, a cena wynika ze stanu ± szum.
  Sprzedaż własnych maszyn handlarzowi z marżą (brak arbitrażu).
- Zapis v4 (migracja v3 → v4).

**M7 — Siedlisko i budowa** _(zrobione)_

- Osobny widok siedliska: siatka budowy (np. 2 × 2 m) na działce z zabudową; tryb budowy z podglądem
  kolizji, obracanie, rozbiórka.
- Budynki z katalogu `data/buildings.json`: garaż i wiata (miejsca na maszyny, a maszyny pod
  dachem zużywają się wolniej), magazyn zbożowy i silosy (**limity magazynu**: koniec
  nieograniczonego `inventory`), stodoła (siano, bele), zbiornik ON (zastępuje stałe 2000 l),
  płyta obornikowa, budynki inwentarskie (dla M8).
- Budowa jako zadanie w kolejce (materiały, czas, koszt); utrzymanie budynków w kosztach rocznych.
- Migracja: istniejące zapisy dostają budynek startowy i pojemności, które nie obcinają zapasów.

**M8 — Zwierzęta** _(zrobione)_

- Kury nioski → tuczniki → bydło mleczne (odblokowanie budynkiem inwentarskim).
- Dzienne żywienie z magazynu: zboże, siano, sianokiszonka, pasza z zakupu. Braki paszy obniżają
  zdrowie i produkcję. Woda i ściółka uproszczone.
- Produkty: jaja i mleko (odbiór przez skup co kilka dni, cena z rynku), żywiec. Obornik i gnojowica
  jako nawóz naturalny (nowy zabieg: rozrzutnik), który zastępuje część nawozu mineralnego.
- Zdrowie, przyrost stada, weterynarz (koszt), wykresy produkcji.

**M9 — Pracownicy** _(zrobione)_

- Gracz plus zatrudnieni: liczba równoczesnych zestawów w polu ograniczona liczbą kierowców.
- Umowy stałe (pensja miesięczna) i sezonowe (żniwa, wykopki); umiejętności: szybkość pracy,
  mniej awarii, obsługa zwierząt (automatyczne karmienie).
- Czas pracy i dni wolne w uproszczeniu; koszty w finansach.
- Wydanie 0.9 → domknięcie Etapu 2 (balans całego roku z botem, jak w M3).

### Etap 3 — plan szczegółowy (2026-12-18)

Kolejność: najpierw pieniądze (kredyty i dopłaty zmieniają skalę gry i są potrzebne do kolejnych
kroków), potem agronomia (płodozmian, pH), dalej wieś (sąsiedzi NPC, przetargi, scalanie),
przetwórstwo z drzewkiem rozwoju, a na końcu nowy obręb.

**M10 — Bank i dopłaty** _(zrobione)_

- Kredyty: obrotowy (3–12 mies.) i inwestycyjny (1–10 lat), raty annuitetowe 1. dnia miesiąca,
  zdolność kredytowa z majątku (bez gotówki) minus zadłużenie, wcześniejsza spłata z prowizją.
  Debet: ujemne saldo kosztuje odsetki karne. Zadłużenie odejmowane od majątku netto.
- Dopłaty obszarowe (uproszczony system ARiMR): wniosek 15 III – 15 V za grunty, na których
  gospodarujesz (własne i dzierżawione), minimum 1 ha. Płatność podstawowa + redystrybucyjna
  (do 30 ha) + ekoschemat za obornik. Zaliczka 70% 16 X, reszta 1 XII. Działka bez żadnego zabiegu
  w danym roku nie dostaje dopłaty.
- Start na 0,79 ha nie łapie się na dopłaty – pierwszy cel: powiększyć gospodarstwo do 1 ha.
- Pozostałość Etapu 2: rok gry z hodowlą i pracownikami w teście z botem.

**M11 — Agronomia: płodozmian i odczyn gleby** _(zrobione)_

- Przedplon wpływa na plon (zboże po zbożu −8…−15%, po rzepaku, ziemniakach lub oborniku premia),
  historia upraw działki (3 lata) na karcie i w warstwie mapy.
- pH gleby (losowe startowe wg klasy, z danych gdy będą); zakwaszanie nawozami; wapnowanie (nowy
  materiał i zabieg, rozsiewacz); badanie gleby (płatne) odsłania pH i zasobność.
- Warstwa mapy „odczyn”, podpowiedzi agronomiczne na pulpicie.

**M12 — Wieś: sąsiedzi, przetargi, scalanie** _(zrobione)_

- Sąsiedzi NPC z gospodarstwami (nazwy, wielkość, styl gry), którzy kupują i dzierżawią ziemię,
  konkurują na rynku ziemi i skupują nadwyżki.
- Przetargi KOWR: licytacja działek z udziałem NPC (oferty w kopertach albo licytacja ustna).
- Scalanie (komasacja w małej skali): sąsiadujące działki gracza łączone w jedno pole robocze –
  jeden przejazd zamiast kilku, mniej nawrotów i dojazdów; koszt geodety i czas procedury.

**M13 — Przetwórstwo i drzewko rozwoju** _(zrobione)_

- Śrutownik i mieszalnik (własna pasza ze zboża), tłocznia oleju (rzepak → olej + makuch),
  mała serowarnia (mleko → ser), sprzedaż bezpośrednia z gospodarstwa.
- Doświadczenie gospodarza za prace i sezony → punkty w drzewku (mechanizacja, agronomia,
  hodowla, handel): szybsza praca, lepsze ceny, tańsze kredyty, mniej awarii.

**M14 — Nowy obręb: Latyczów** _(zrobione)_

- Import Latyczowa (060605_2.0009) z plików GML w `startFiles` + BDOT10k, mapa z dwoma obrębami,
  działki do kupienia za miedzą, dłuższe dojazdy; świat wieloobrębowy w danych i w zapisie.
- Wydanie 1.0 – domknięcie Etapu 3.

### Etap 4 — plan szczegółowy (2026-12-18)

Cel: gra online bez utraty gry offline. Konto jest opcjonalne – bez logowania wszystko działa jak
w 1.0 (zapis lokalny, plik w wersji Windows). Symulacja nadal biegnie u gracza (każdy ma własny
czas gry i prędkość ×1–×100), serwer przechowuje zapisy, prowadzi wspólny rynek i rankingi.

**Założenia i ograniczenia**

- Każdy gracz ma własną kopię świata (Dworzyska + Latyczów) i własny kalendarz – nie ma wspólnej
  mapy ani wspólnych działek. „Wspólny” jest rynek w czasie rzeczywistym, nie czas gry.
- Stan gry powstaje u klienta, więc serwer nie może mu ufać bez weryfikacji. Do czasu M18
  (odtwarzanie komend na serwerze) handel ma limity, a tryb boga jest z niego wyłączony.
- Zapis waży ok. 0,8 MB JSON (60 KB po gzip) – localStorage (~5 MB) mieści tylko kilka slotów.
  Przejście na IndexedDB z kompresją jest potrzebne niezależnie od kont (M15).

**Decyzje do podjęcia przed M15** (wpływają na całą resztę)

1. Technologia serwera na hostingu cPanel: **Node.js** (jeśli hosting ma „Setup Node.js App”)
   albo **PHP 8 + MySQL** (dostępne zawsze). Node pozwala uruchomić na serwerze ten sam `core`
   (walidacja i odtwarzanie komend w M18); przy PHP weryfikacja M18 wymaga osobnej usługi albo
   zostaje uproszczona do limitów.
2. Logowanie: e-mail + hasło (z potwierdzeniem e-mailem i resetem hasła) czy także logowanie
   kontem Google.
3. Zakres wspólnego rynku: tylko płody i materiały, czy także używane maszyny między graczami.

**M15 — Fundament online: IndexedDB, serwer, konta**

- Zapisy lokalne w IndexedDB z kompresją (CompressionStream / gzip), migracja z localStorage
  przy pierwszym uruchomieniu; więcej slotów, autozapis bez ryzyka przekroczenia limitu.
- Serwer API pod `/api` na tym samym hostingu (wybrana technologia), baza: użytkownicy, sesje,
  zapisy, ogłoszenia, dziennik zdarzeń. Wdrożenie w tym samym workflow co `dist/`.
- Konta: rejestracja, logowanie, wylogowanie, reset hasła, potwierdzenie e-maila; hasła
  argon2id/bcrypt, sesja w ciasteczku HttpOnly + SameSite, ochrona CSRF, limity prób logowania.
- RODO: polityka prywatności, eksport danych, usunięcie konta z zapisami; minimum danych
  (e-mail, nazwa gospodarstwa).
- UI: ekran konta w menu startowym, stan „offline / zalogowany” w górnym pasku.

**M16 — Zapisy w chmurze**

- `ApiSaveRepository` za istniejącym interfejsem `SaveRepository`; zapis lokalny zawsze
  pierwszy, chmura synchronizowana w tle (offline-first, kolejka przy braku sieci).
- Konflikty: wersja zapisu (ETag / licznik); gdy gra była zmieniona na dwóch urządzeniach –
  wybór „ten komputer / chmura” z podglądem daty, gotówki i dnia gry.
- Limit slotów na konto, historia kilku ostatnich wersji (przywracanie), kompresja w transporcie.
- Wersja Windows: te same konta i zapisy (gra w przeglądarce i na Windows na jednym zapisie).

**M17 — Wspólny rynek**

- Tablica ogłoszeń między graczami w czasie rzeczywistym: sprzedaż płodów i materiałów (opcjonalnie
  używanych maszyn) za złotówki gry. Wystawienie zdejmuje towar z zapisu (komenda w `core`,
  potwierdzona przez serwer), zakup pobiera gotówkę; serwer jest powiernikiem (escrow).
- Rozliczenie przez „skrzynkę” – dostawy i wpłaty trafiają do gry przy najbliższej synchronizacji
  jako zdarzenia (z transportem: dzień gry na dostawę jak przy zamówieniach ze sklepu).
- Ochrona przed nadużyciami do czasu M18: tylko gry w trybie normalnym, ceny w widełkach względem
  skupu (np. 70–130%), dzienne limity obrotu, nowe konta z karencją.
- Notowania wspólne (opcjonalnie): średnie ceny transakcji graczy jako dodatkowa informacja
  rynkowa, bez wpływu na skup w grach offline.

**M18 — Weryfikacja i rankingi**

- Dziennik komend przy zapisie w chmurze; serwer odtwarza grę z ziarna i komend tym samym `core`
  (deterministyczny – sfc32 w stanie, bez Math.random/Date.now) i porównuje wynik z zapisem.
- Rankingi gier zweryfikowanych: majątek netto po roku / trzech latach, plon z hektara, gospodarstwo
  na start 0,79 ha; sezonowe wyzwania (ten sam start i ziarno dla wszystkich).
- Gry niezweryfikowane (edytowane, tryb boga) – oznaczone i bez rankingów i rynku.
- Wydanie 2.0 – domknięcie Etapu 4.

---

## 8. Ryzyka i ograniczanie

| Ryzyko                                                                               | Ograniczenie                                                                                                                              |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Brak działek Dworzysk w obecnych GML; niestabilne stronicowanie WFS (208 duplikatów) | zapytanie po ID obrębu, kafle po ok. 500 m, deduplikacja i kontrola liczebności; uzupełnienia z ULDK; do tego czasu jawny fallback        |
| EGiB w usłudze zbiorczej bez klasy gleby i użytku                                    | użytek z BDOT10k; klasa gleby z prawdziwego źródła, jeśli je wskażesz, inaczej szacunkowa z flagą `estimated`                             |
| Usługi GUGiK niedostępne lub ograniczone                                             | tryb offline z plików; importer i gra działają bez sieci                                                                                  |
| Bardzo wąskie pasy (6–13 m) słabo widoczne przy oddaleniu                            | LOD: kontur i etykieta z oddali, minimalna grubość linii w pikselach                                                                      |
| Prawdziwe marki to znaki towarowe                                                    | nazwy tylko w `data/names/*.json`, przełącznik real/fikcyjne; logotypów nie odtwarzam (rysunki są generyczne, tylko kolory w stylu marki) |
| Ogromny zakres                                                                       | twarde kamienie milowe; najpierw działająca pętla (M3), potem szerokość                                                                   |
| Determinizm psuty przez czas rzeczywisty                                             | core nie zna `Date.now` ani `Math.random`; test „ziarno → identyczny stan po N dniach”                                                    |
| Limit localStorage (ok. 5 MB)                                                        | geometria świata nie jest w zapisie (tylko stan dynamiczny); lz-string; ograniczone logi i historia cen                                   |
| Budowa .exe z WSL/Linux wymaga Wine                                                  | `dist:win` uruchamiany na Windows albo w GitHub Actions; lokalnie z WSL tylko `--dir` do testu                                            |
| Pixi v8 nie ma renderera Canvas2D (tylko WebGL/WebGPU)                               | wymagany WebGL; czytelny komunikat, gdy go brak                                                                                           |

---

## Decyzje użytkownika (2026-12-17)

1. Pliki wejściowe: `startFiles/`.
2. **Prawdziwe marki** (nakładka `names/real.json` domyślna; struktura pozwala podmienić nazwy).
3. Ciągnik startowy: **Ursus C-330** (drugi do wyboru: Władimirec T-25, jak w prototypie).
4. Kolejność sprzętu: polskie klasyki → blok wschodni → zachód (próg odblokowania: rok/poziom).
5. Dane geo pobieram sam (ULDK, WFS EGiB, BDOT10k).
6. Doba gry = 10 min realnych przy ×1; prędkości do **×100**; kalendarz **365 dni**.
7. Grafika: **wektor**.
8. M1 jako pionowy przekrój.
9. Git: `git@github.com:kristopher1/polska-farma.pl.git`, gałąź `main`.
10. Lokalnie: Apache na WSL, `local.farmsimulator.pl` → `dist/` (konfiguracja w `deploy/apache/`).

## Zmiany planu

- Specyfikacja mówiła o fikcyjnych markach; użytkownik zdecydował: prawdziwe marki.
- Działki Dworzysk z ULDK zamiast WFS EGiB (usługa zbiorcza ich nie wydaje).
- Numeracja kamieni po M1 (pionowy przekrój) przesunęła się. Stan realizacji:
  - **M1** (2026-12-17) – pionowy przekrój: rdzeń, mapa Dworzysk, cykl polowy, zapis, deploy.
  - **M2** (2026-12-17) – graf dróg BDOT10k (dojazdy wg nawierzchni) i pełny łańcuch łąkowy.
  - **M3** (2026-12-17) – ekonomia Etapu 1: dzierżawa, koniunktura na rynku ziemi, odsetki,
    podatek rolny, majątek netto, pulpit „do zrobienia”, finanse z wykresami, migracja zapisu v1→v2,
    test roku gry (bot + zapis/odczyt), renderowanie mapy na żądanie.
  - **M4** (2026-12-17) – oprawa i wygoda: kolejka zadań (praca po zwolnieniu maszyn),
    zaznaczanie wielu działek (Shift + klik) z zabiegiem po kolei i zakupem hurtem, menu
    kontekstowe (PPM), samouczek (siedlisko → 227 → orka → uprawa → siew), pogoda cząsteczkowa
    (deszcz, śnieg, mgła, burza z błyskami), dźwięk proceduralny Web Audio (efekty + tła deszczu
    i silników, podmiana na pliki), poziomy trudności, ustawienia grafiki i dźwięku, migracja v2→v3.
    Bez przeciągania zestawu na pole (zastąpione menu PPM i wysyłką z karty).
  - **M5** (2026-12-17) – wersja Windows: Electron 41 + electron-builder (instalator NSIS
    i wersja przenośna x64), gra serwowana protokołem app:// z dist/, preload z wąskim API
    zapisów, FileSaveRepository → %APPDATA%\PolskaFarma\saves (zapis atomowy + .bak),
    ikona generowana kodem (tools/make-icon.ts), wersja 0.5.0 w menu, workflow
    „Wydanie Windows” po tagu v*._._ (windows-latest, wydanie z plikami .exe).
  - **M6** (2026-12-18) – Etap 2, część 1: paliwo (zbiornik + stacja, cena dnia ON), awarie maszyn
    (przestój, koszt, ryzyko w oknie wysyłki), prognoza pogody na 7 dni z niepewnością, giełda
    maszyn używanych i sprzedaż maszyn, migracja v3→v4. Plan Etapu 2 rozpisany na M6–M9 (sekcja 7).
  - **M7** (2026-12-18) – siedlisko i budowa. Plac siedliska to wschodni koniec działki 227 (ok. 82 × 13 m,
    siatka 2 × 2 m wzdłuż pasa), wycięty z pola: pole 227 ma teraz ok. 0,50 ha (ewid. 0,6039 ha).
    Tryb budowy na mapie (widmo, R – obrót, PPM/Esc – anuluj), budowa jako zadanie w kolejce,
    przerwanie (zwrot 70%) i rozbiórka. Katalog `data/buildings.json`: zbiorniki ON, garaż, wiata,
    silos, magazyn zbożowy, przechowalnia, stodoła. Pojemności magazynów (zboża / okopowe / siano / ON):
    nadwyżka zbioru idzie do skupu po 90% ceny. Maszyny bez miejsca pod dachem tracą stan, utrzymanie
    budynków co miesiąc. Zapis v5 (dom i zbiornik stawiane przy wczytaniu starego zapisu).
    Zmiana względem planu: zamiast osobnego widoku siedliska tryb budowy na mapie (ta sama kamera i kontekst).
  - **M8** (2026-12-18) – zwierzęta: kury nioski (30 miejsc w domu, kurnik 200), tuczniki w partiach
    (chlewnia 40, tucz 30 → 115 kg, sprzedaż wg masy i ceny żywca), krowy mleczne (obora 12).
    Dzienne żywienie z magazynu: pasza treściwa i objętościowa, najpierw najtańsza, z możliwością
    wyłączenia płodów; mieszanka paszowa w sklepie. Zdrowie (głód → spadek, padnięcia), weterynarz,
    koszty bieżące. Mleko odbierane co 2 dni, jaja co tydzień (ceny rynkowe). Obornik na płycie
    obornikowej, nowy zabieg „rozrzucanie obornika” (Fortschritt T 088) – uprawa po oborniku liczy
    się jako nawieziona. Stado w majątku netto. Zapis v6.
    Ograniczenie: plac siedliska (ok. 82 × 13 m) mieści obora + chlewnię albo oborę + magazyny –
    do rozważenia powiększanie siedliska kosztem pola.
  - **M9** (2026-12-18) – pracownicy: każda praca polowa ma kierowcę (gospodarz + zatrudnieni);
    gdy wszyscy są zajęci, zestaw czeka w kolejce. Wybór kierowcy w oknie wysyłki (domyślnie
    najwcześniej wolny). Rynek pracy co tydzień: kierowcy i oborowi, umowy stałe (pensja 1. dnia
    miesiąca, odprawa ½ pensji) i sezonowe (płatne z góry, wygasają). Szybkość kierowcy skraca pracę,
    staranność zmienia awaryjność. Obsługa zwierząt w godzinach (gospodarz 3 h, oborowy 8 h × umiejętność);
    brak rąk obniża wydajność i zdrowie stada. Zapis v7, wersja 0.9.0.
  - Etap 2 zrealizowany (M6–M9). Etap 3 rozpisany na M10–M14 (sekcja 7).
  - **M10** (2026-12-18) – bank i dopłaty: kredyt obrotowy i inwestycyjny (annuitet, zdolność z majątku,
    wcześniejsza spłata z prowizją), odsetki karne od debetu, zadłużenie w majątku netto. Dopłaty
    obszarowe: wniosek 15 III – 15 V (min. 1 ha), płatność podstawowa + redystrybucyjna + ekoschemat
    za obornik, zaliczka 16 X, reszta 1 XII, działki bez zabiegu w roku bez dopłaty. Panel „Bank
    i dopłaty” (N). Test roku gospodarstwa z hodowlą (bot: kredyt, kurnik, chlewnia, pracownicy) –
    po nim korekta balansu: mieszanka paszowa 1,25 zł/kg, pensje 3200–5200 zł. Zapis v8, wersja 0.10.0.
  - **M11** (2026-12-18) – agronomia: przedplon ustalany przy siewie (ta sama uprawa −15%, zboże po
    zbożu −8%, zboże po rzepaku/okopowych +6%, okopowe/rzepak po zbożu +3%); historia 3 zbiorów na
    karcie działki, przedplon startowy po poprzednim gospodarzu. pH startowe z klasy gleby ± 0,5
    (stałe dla działki), zakres optymalny dla każdej uprawy; nawożenie i zbiór zakwaszają.
    Wapnowanie (wapno 230 zł/t, 2 t/ha, +0,7 pH) rozsiewaczem nawozu albo obornika. Badanie gleby
    90 zł/działkę, ważne 4 lata – bez niego pH jest nieznane, ale działa. Warstwa mapy „Odczyn”,
    podpowiedzi w oknie siewu i na pulpicie. Zmiana planu: zamiast osobnego badania zasobności (P, K)
    – tylko pH; nowe pola stanu opcjonalne, bez podbicia wersji zapisu. Wersja 0.11.0.
  - **M12** (2026-12-18) – wieś: 8 sąsiadów z nazwiskami i stylem (powiększa / gospodaruje /
    emeryt), każdy dostaje najbliższe działki; emeryci częściej sprzedają i wydzierżawiają, oferty
    znikające z rynku kupuje sąsiad (komunikat, gdy przy ziemi gracza). Przetargi KOWR co ~40 dni:
    cena wywoławcza 85% wartości, wadium 10%, oferty w kopertach przez 14 dni, protokół z ofertami
    sąsiadów (przyległa ziemia = wyższa oferta). Scalanie: zaznaczone przyległe działki własne
    o jednakowym stanie → pole robocze po 30 dniach procedury (1500 zł + 400 zł/dz.); jedna praca
    na wszystkich działkach, szerokość z sumy pasów, jeden dojazd. Losowość wsi z hasha (nie zużywa
    RNG gry). Zmiana planu: scalanie bez łączenia geometrii na mapie – działki zostają osobne
    w ewidencji, łączy je pole robocze (jak w praktyce przy wspólnej uprawie pasów). Panel „Wieś
    i przetargi” (O). Zapis v9, wersja 0.12.0.
  - **M13** (2026-12-18) – przetwórstwo: śrutownik z mieszalnikiem (zboże → mieszanka, 3 t/dzień),
    tłocznia (1 t rzepaku → 320 l oleju + 650 kg makuchu), serowarnia (300 l mleka/dzień → ser,
    mleko zatrzymywane z odbioru), sklep przy gospodarstwie (dzienny popyt na jaja, ser, olej,
    ziemniaki, narzut 40%). Przetwórnie pracują raz na dobę z magazynu; wybór surowca, wstrzymanie
    i opłacalność po dzisiejszych cenach na karcie budynku. Drzewko rozwoju: XP za hektary prac,
    sprzedaż i przerób; poziom = punkt; 4 gałęzie × 3 stopnie (szybsza praca, rzadsze awarie,
    mniej paliwa; plony, nasiona; produkcja, upadki, pasza; ceny sprzedaży, materiały, kredyty).
    Panel „Rozwój gospodarza” (U); klawisz panelu „Wieś” zmieniony z W (kolizja z Magazynem) na O.
    Zmiana planu: bez kosztu pracy przy przetwórstwie (koszt energii i opakowań na jednostkę).
    Zapis v10, wersja 0.13.0.
  - **M14** (2026-12-18) – Latyczów: importer dołącza obręb 060605_2.0009 z GML EGiB w `startFiles`
    (1986 działek) do świata Dworzysk – wspólny układ współrzędnych (liczony od Dworzysk, więc
    zapisy się nie przesuwają), wspólny graf dróg BDOT10k (dojazdy do 5,2 km), użytki z BDOT10k.
    Numery działek Latyczowa z dopiskiem obrębu, obręb na karcie działki. Stare zapisy dostają
    brakujące działki przy wczytaniu (losowość z hasha, bez zmiany RNG gry). Świat: 2943 działki,
    3 MB. Zmiany planu: jeden świat z dwoma obrębami zamiast osobnej mapy; granica Latyczowa
    nieznana (brak w danych), klasy gleby szacunkowe (pole KLASOUZYTKI_EGIB w usłudze jest puste).
    Wersja 1.0.0.
  - **Etap 3 zrealizowany (M10–M14), wydanie 1.0.** Etap 4 rozpisany na M15–M18 (sekcja 7);
    przed M15 decyzje: technologia serwera (Node / PHP), sposób logowania, zakres wspólnego rynku.
- Przy przejęciu działki (zakup, dzierżawa) uprawa sąsiada zostaje u niego – bez darmowych plonów.
