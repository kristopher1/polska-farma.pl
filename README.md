# Polska Farma

Ekonomiczny symulator gospodarstwa na prawdziwej mapie wsi **Dworzyska** (gm. Izbica, pow. krasnostawski).
TypeScript (strict) · Vite · PixiJS · Preact · Vitest.

Dane: GUGiK (geoportal.gov.pl) – ULDK, EGiB (usługa zbiorcza WFS), BDOT10k.

## Uruchomienie

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # testy rdzenia symulacji
npm run lint       # ESLint
npm run build      # wersja produkcyjna → dist/
```

Lokalnie przez Apache (WSL): `deploy/apache/local.farmsimulator.pl.conf` → serwuje `dist/`
pod `http://local.farmsimulator.pl` (instrukcja w pliku konfiguracji).

## Sterowanie

Mysz: przeciąganie – przesuwanie mapy, kółko – zoom, klik – karta działki, Shift + klik – zaznaczanie
wielu działek (zabieg po kolei, zakup hurtem), prawy przycisk – menu działki.
Klawisze: `Spacja` pauza, `1`–`5` prędkość (×1 … ×100), `H` siedlisko, `L` warstwa mapy, `+`/`−` zoom,
`G M W S K Z F D` panele, `Ctrl+S` zapis, `Esc` zamknij.

## Rozgrywka (stan M4)

- Pola: orka → uprawa → siew → nawożenie → oprysk → zbiór (magazyn albo skup).
- Łąki: koszenie → przetrząsanie → zgrabianie → prasowanie → owijanie → zbiór bel.
  Pokos schnie zależnie od pogody (przetrząsanie przyspiesza, deszcz moczy i obniża jakość).
  Suche (≤ 22%) → siano w kostkach lub belach; podsuszone (≤ 65%) → bele sianokiszonki,
  które trzeba owinąć folią. Bele okrągłe ładuje się TUR-em, kostki przyczepą.
- Dojazdy liczone po grafie dróg BDOT10k: asfalt, gruntówka (wolniej) i miedza (najwolniej).
- Ziemia: kupno, sprzedaż i dzierżawa (3 lata, do 1 października, czynsz z góry za rok).
  Ceny i czynsze idą za indeksem koniunktury (trend + wahania).
- Finanse: odsetki od gotówki co miesiąc, podatek rolny w 4 ratach, majątek netto,
  wykresy gotówki i majątku oraz przychodów i kosztów; pulpit z listą „do zrobienia”.

## Mapa z danych Geoportalu

Wynik importu jest w repozytorium (`public/worlds/dworzyska.json`), więc do gry nie trzeba nic pobierać.
Aby zbudować mapę od nowa:

1. Działki obrębu z ULDK → `geodata/raw/uldk_*.jsonl` i granica obrębu → `geodata/raw/obreb.txt`
   (usługa zbiorcza EGiB **nie wydaje** działek obrębu 060604_5.0002, dlatego ULDK).
2. BDOT10k powiatu: `https://opendata.geoportal.gov.pl/bdot10k/schemat2021/06/0606_GML.zip`,
   warstwy `OT_SKDR_L, OT_PTTR_A, OT_PTLZ_A, OT_PTWP_A, OT_PTZB_A, OT_SWRM_L, OT_SWRS_L` → `geodata/bdot10k/xml/`.
3. Budynki i działki sąsiednich obrębów z WFS EGiB → `startFiles/ms_*.gml`.
4. `npm run geo:import` → `public/worlds/dworzyska.json`.

Uwagi: GML z EGiB ma osie `N E`, BDOT10k i GeoJSON `E N` – importer to obsługuje.
Klasy gleb są **szacunkowe** (usługa zbiorcza EGiB nie podaje klasoużytków).

## Struktura

```
data/            katalogi i balans gry (JSON) – uprawy, towary, maszyny, nazwy marek, balans
src/core/        czysta symulacja (bez DOM): zegar, RNG z ziarnem, komendy, zdarzenia, systemy, migracje
src/data-access/ repozytoria (zapis gry, mapy) za interfejsami; wybór implementacji w factory.ts
src/render/      PixiJS: mapa, warstwy, maszyny
src/ui/          Preact: HUD, panele, karta działki, okna
tools/import-geo dane GUGiK → świat gry
tests/           Vitest
docs/PLAN.md     plan, decyzje, kamienie milowe
```

## Deploy

`.github/workflows/deploy.yml`: push na `main` → typy, lint, testy, build na GitHubie → kopiowanie `dist/` przez SCP.
Wymagane w repozytorium: zmienne `SSH_HOST`, `SSH_USERNAME`, `SSH_PORT`, `DEPLOY_PATH`, sekret `SSH_KEY`.

## Wersja Windows (.exe)

```bash
npm run electron    # uruchomienie okna Electrona (wymaga ekranu)
npm run dist:win    # release/PolskaFarma-<wersja>-instalator.exe i -przenosna.exe
npm run icon        # ponowne wygenerowanie ikony (build/icon.png, build/icon.ico)
```

- Wersja przenośna buduje się także na Linuksie/WSL; instalator NSIS wymaga Windows (lub Wine) –
  najprościej przez GitHub Actions.
- Zapisy gry w wersji Windows: `%APPDATA%\PolskaFarma\saves\*.json` (poprzednia wersja jako `.bak`).
  W przeglądarce zapisy zostają w localStorage. Eksport/import `.json` działa w obu.
- Wydanie: podnieś `version` w `package.json`, zrób commit, potem `git tag v0.5.0 && git push --tags`.
  Workflow „Wydanie Windows” zbuduje oba pliki .exe i dołączy je do wydania na GitHubie.
- Pliki nie są podpisane certyfikatem, więc Windows SmartScreen pokaże ostrzeżenie
  („Więcej informacji → Uruchom mimo to”).
