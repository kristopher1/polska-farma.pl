import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { env, ui } from '../app/store';
import { MONTH_NAMES_GEN, SPEEDS, inWindow } from '../core/time';
import { STAGE_NAMES } from '../core/systems/crops';
import { fmtMoney } from './format';
import { PANELS } from './Panels';

const content = () => env.game!.sim.content;
const md = (w: [number, number]) => `${w[1]} ${MONTH_NAMES_GEN[w[0] - 1]}`;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTHS = [
  'Styczeń',
  'Luty',
  'Marzec',
  'Kwiecień',
  'Maj',
  'Czerwiec',
  'Lipiec',
  'Sierpień',
  'Wrzesień',
  'Październik',
  'Listopad',
  'Grudzień',
];

/** Dzień roku (1–365) → [miesiąc, dzień]. */
function fromDoy(doy: number): [number, number] {
  let d = ((doy - 1 + 365) % 365) + 1;
  for (let m = 0; m < 12; m++) {
    if (d <= DAYS_IN_MONTH[m]!) return [m + 1, d];
    d -= DAYS_IN_MONTH[m]!;
  }
  return [12, 31];
}
function toDoy([m, d]: [number, number]): number {
  return DAYS_IN_MONTH.slice(0, m - 1).reduce((a, x) => a + x, 0) + d;
}

/**
 * Orientacyjny termin dojrzałości: stopniodni z przeciętnych temperatur miesięcznych, licząc od
 * początku okna siewu. Pogoda w grze jest losowa, więc to tylko szacunek.
 */
function estHarvest(cropId: string): [number, number] | null {
  const c = content();
  const crop = c.crop(cropId);
  const temps = c.balance.climate.meanTempC;
  const need = crop.stagesGdd[crop.stagesGdd.length - 1]!;
  let doy = toDoy(crop.sowWindow[0]);
  let sum = 0;
  for (let i = 0; i < 730; i++) {
    const [m] = fromDoy(doy);
    sum += Math.max(0, temps[m - 1]! - crop.baseTempC);
    if (sum >= need) return fromDoy(doy);
    doy++;
  }
  return null;
}

type SectionId =
  | 'start'
  | 'field'
  | 'crops'
  | 'calendar'
  | 'soil'
  | 'meadow'
  | 'animals'
  | 'machines'
  | 'buildings'
  | 'land'
  | 'money'
  | 'people'
  | 'keys';

const SECTIONS: [SectionId, string][] = [
  ['start', 'Pierwsze kroki'],
  ['field', 'Prace polowe'],
  ['crops', 'Uprawy i plony'],
  ['calendar', 'Kalendarz prac'],
  ['soil', 'Gleba i płodozmian'],
  ['meadow', 'Łąki i siano'],
  ['animals', 'Zwierzęta'],
  ['machines', 'Maszyny i kolejka'],
  ['buildings', 'Budynki i przetwórstwo'],
  ['land', 'Ziemia'],
  ['money', 'Pieniądze'],
  ['people', 'Ludzie i rozwój'],
  ['keys', 'Sterowanie'],
];

function Tip({ children }: { children: ComponentChildren }) {
  return <p class="tip small">💡 {children}</p>;
}

function Start() {
  const b = content().balance;
  return (
    <>
      <h3>O co chodzi w grze</h3>
      <p>
        Prowadzisz małe gospodarstwo na prawdziwej mapie wsi (Dworzyska i okolice, dane z ewidencji gruntów).
        Zaczynasz od starego ciągnika, podstawowego sprzętu i kilku wąskich pasów ziemi. Uprawiasz pola,
        sprzedajesz plony, kupujesz maszyny i ziemię, budujesz siedlisko, hodujesz zwierzęta. Nie ma jednego
        celu: chodzi o to, żeby gospodarstwo rosło i zarabiało.
      </p>
      <h3>Czas</h3>
      <ul>
        <li>
          Rok ma 365 dni, gra zaczyna się {b.startDate.day} {MONTH_NAMES_GEN[b.startDate.month - 1]}. Przy
          prędkości ×1 doba trwa ok. 10 minut.
        </li>
        <li>
          Prędkości:{' '}
          {SPEEDS.filter((x) => x > 0)
            .map((x) => `×${x}`)
            .join(', ')}
          . <kbd>Spacja</kbd> pauzuje, klawisze <kbd>1</kbd>–<kbd>{SPEEDS.length - 1}</kbd> zmieniają
          prędkość. Przycisk „+1 d” przewija dzień.
        </li>
        <li>
          Pogoda zmienia się codziennie. Prognoza na {b.forecastDays} dni jest w górnym pasku, a im dalej w
          przyszłość, tym mniej jest pewna.
        </li>
      </ul>
      <h3>Pierwszy sezon krok po kroku</h3>
      <ol>
        <li>Kliknij swoją działkę na mapie (żółta ramka). Otworzy się karta działki.</li>
        <li>
          <b>Orka</b>: wybierz zestaw (ciągnik + pług) i „Wyślij zestaw”. Ciągnik dojedzie z siedliska i
          zaorze pole pasami.
        </li>
        <li>
          <b>Uprawa</b> (brona / kultywator) przygotowuje glebę do siewu. Możesz ją pominąć, ale plon będzie
          niższy o {pct(1 - b.yield.noCultivation)}.
        </li>
        <li>
          <b>Siew</b>: wybierz uprawę oznaczoną ✓ (teraz jest jej termin). Nasiona kupisz w Sklepie rolniczym.
        </li>
        <li>
          Gdy uprawa rośnie: <b>nawożenie</b> i <b>oprysk</b>. Każdy pominięty zabieg obniża plon.
        </li>
        <li>
          Gdy uprawa jest <b>dojrzała</b>, wyślij kombajn. Plon trafi do magazynu albo od razu do skupu.
        </li>
        <li>Sprzedaj plon w Skupie wtedy, gdy cena jest dobra. W żniwa ceny zwykle spadają.</li>
      </ol>
      <Tip>
        Pulpit (<kbd>G</kbd>) podpowiada, co zrobić dalej, a panel Pola (<kbd>E</kbd>) pokazuje wszystkie
        działki naraz z zalecanym zabiegiem (podświetlony przycisk).
      </Tip>
      <h3>Mapa</h3>
      <ul>
        <li>Przeciąganie przesuwa mapę, kółko myszy przybliża i oddala.</li>
        <li>
          Lewy klik: karta działki. <kbd>Shift</kbd> + klik: zaznaczanie wielu działek (zabieg po kolei, zakup
          hurtem, scalanie). Prawy klik: szybkie menu działki.
        </li>
        <li>
          Warstwy (lewy dolny róg, <kbd>L</kbd>) pokazują uprawy, gleby, własność i inne informacje.
        </li>
        <li>Najechanie na działkę pokazuje jej numer, powierzchnię, klasę gleby i uprawę.</li>
      </ul>
      <h3>Zapis</h3>
      <p>
        Gra zapisuje się sama. <kbd>Ctrl</kbd>+<kbd>S</kbd> albo ikona dyskietki zapisuje od razu. Plik zapisu
        możesz wyeksportować w Ustawieniach.
      </p>
    </>
  );
}

function Field() {
  const b = content().balance;
  return (
    <>
      <h3>Kolejność prac na polu ornym</h3>
      <table class="table">
        <thead>
          <tr>
            <th>Zabieg</th>
            <th>Kiedy</th>
            <th>Po co</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>🟫 Obornik</td>
            <td>na ściernisko albo zaoraną działkę, przed siewem</td>
            <td>
              {b.manure.tPerHa} t/ha. Uprawa po oborniku liczy się jako nawieziona, a w dopłatach jest za to
              ekoschemat.
            </td>
          </tr>
          <tr>
            <td>⚪ Wapnowanie</td>
            <td>po zbiorze, na ściernisko albo przed orką</td>
            <td>
              {b.agronomy.limeTPerHa} t/ha podnosi pH o {b.agronomy.limeRaise}
            </td>
          </tr>
          <tr>
            <td>⛏ Orka</td>
            <td>po zbiorze (ściernisko)</td>
            <td>bez niej nie da się siać</td>
          </tr>
          <tr>
            <td>〰 Uprawa</td>
            <td>po orce</td>
            <td>bez niej plon −{pct(1 - b.yield.noCultivation)}</td>
          </tr>
          <tr>
            <td>🌱 Siew</td>
            <td>po orce lub uprawie, w terminie uprawy</td>
            <td>za każdy dzień spóźnienia plon −{(b.yield.lateSowPerDay * 100).toLocaleString('pl-PL')}%</td>
          </tr>
          <tr>
            <td>🧪 Nawożenie</td>
            <td>na rosnącą uprawę, raz w sezonie</td>
            <td>bez nawozu plon −{pct(1 - b.yield.noFertilizer)}</td>
          </tr>
          <tr>
            <td>💧 Oprysk</td>
            <td>na rosnącą uprawę, raz w sezonie</td>
            <td>bez oprysku plon −{pct(1 - b.yield.noSpray)}</td>
          </tr>
          <tr>
            <td>🌾 Zbiór</td>
            <td>gdy uprawa jest w fazie „Dojrzałe”</td>
            <td>plon do magazynu albo od razu do skupu</td>
          </tr>
        </tbody>
      </table>
      <h3>Wzrost uprawy</h3>
      <p>
        Uprawa rośnie dzięki ciepłu. Każdego dnia zbiera stopniodni, czyli nadwyżkę temperatury dnia ponad
        próg uprawy. Po przekroczeniu kolejnych progów przechodzi przez fazy: {STAGE_NAMES.join(' → ')}. W
        zimie rośnie bardzo wolno, więc ozime dojrzewają dopiero latem następnego roku.
      </p>
      <h3>Od czego zależy plon</h3>
      <ul>
        <li>
          <b>Klasa gleby</b>: od I (×{b.soilYieldFactor.I}) do VI (×{b.soilYieldFactor.VI}). Plony w tabeli
          upraw podano dla klasy IIIb.
        </li>
        <li>
          <b>Zabiegi</b>: uprawa przedsiewna, termin siewu, nawożenie, oprysk (patrz tabela wyżej).
        </li>
        <li>
          <b>Pogoda sezonu</b>: najlepiej, gdy pada w ok. 35% dni wegetacji. Susza i nadmiar wody obniżają
          plon nawet o 25%.
        </li>
        <li>
          <b>Przedplon i pH</b>: patrz rozdział „Gleba i płodozmian”.
        </li>
        <li>
          <b>Poziom trudności</b> i umiejętności gospodarza (drzewko rozwoju).
        </li>
        <li>Losowy rozrzut ok. ±{pct(b.yield.noise)}.</li>
      </ul>
      <h3>Zabieg na wielu działkach</h3>
      <p>
        Zaznacz działki (<kbd>Shift</kbd> + klik na mapie albo pola wyboru w panelu Pola) i wybierz zabieg.
        Jeden zestaw obrobi je po kolei: każda działka dostaje osobne zadanie w kolejce. Przy siewie wybrana
        uprawa idzie na wszystkie zaznaczone działki.
      </p>
      <h3>Scalanie działek (geodeta)</h3>
      <p>
        Sąsiadujące działki na własność, w tym samym stanie, możesz scalić w jedno pole robocze. Zaznacz je i
        kliknij „Scal działki”. Geodeta pracuje ok. {b.village.consolidationDays} dni i kosztuje{' '}
        {fmtMoney(b.village.consolidationFee)} + {fmtMoney(b.village.consolidationPerParcel)} za działkę. Pole
        scalone obrabia się jednym przejazdem, więc jest mniej dojazdów i nawrotów, a szerokie maszyny lepiej
        się sprawdzają. Do końca procedury uprawiaj te działki jednakowo. Dzierżawionej ziemi nie da się
        scalić, a scalone pole można później podzielić w panelu Wieś.
      </p>
      <Tip>
        Wąskie pasy to głównie nawroty: na pasie 10 m szerokim pług 1 m zawraca 10 razy. Szersza maszyna i
        scalone pole skracają pracę bardziej niż mocniejszy ciągnik.
      </Tip>
    </>
  );
}

function Crops() {
  const c = content();
  const b = c.balance;
  const crops = c.crops.filter((x) => x.id !== 'grass');
  return (
    <>
      <p>
        Plony dla gleby klasy IIIb przy wszystkich zabiegach. Termin zbioru jest szacunkiem z przeciętnej
        pogody, liczonym od początku okna siewu. W grze dojrzałość zależy od rzeczywistej temperatury w danym
        roku.
      </p>
      <table class="table">
        <thead>
          <tr>
            <th>Uprawa</th>
            <th>Siew</th>
            <th>Zbiór ok.</th>
            <th>Plon</th>
            <th>Nasiona / nawóz / oprysk na ha</th>
            <th>pH</th>
          </tr>
        </thead>
        <tbody>
          {crops.map((x) => {
            const h = estHarvest(x.id);
            const cd = c.commodity(x.commodity);
            const seed = c.commodity(x.seed);
            return (
              <tr key={x.id}>
                <td>
                  <b>{x.name}</b>
                  <div class="small muted">
                    {x.winter ? 'ozima · ' : ''}
                    {{ cereal: 'zboże', oilseed: 'oleista', root: 'okopowa', corn: 'kukurydza' }[
                      x.group as 'cereal' | 'oilseed' | 'root' | 'corn'
                    ] ?? x.group}
                  </div>
                </td>
                <td>
                  {md(x.sowWindow[0])} – {md(x.sowWindow[1])}
                </td>
                <td>{h ? `${MONTHS[h[0] - 1]!.toLowerCase()}${x.winter ? ' (nast. roku)' : ''}` : '—'}</td>
                <td>
                  {x.baseYieldTph.toLocaleString('pl-PL')} t/ha
                  <div class="small muted">≈ {fmtMoney(x.baseYieldTph * cd.basePrice)}/ha</div>
                </td>
                <td class="small">
                  {x.seedKgPerHa.toLocaleString('pl-PL')} {seed.unit} · {x.fertKgPerHa} kg ·{' '}
                  {x.sprayLPerHa ? `${x.sprayLPerHa} l` : 'bez oprysku'}
                </td>
                <td>
                  {x.phRange[0]}–{x.phRange[1]}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h3>Wskazówki do upraw</h3>
      <ul>
        <li>
          <b>Ozime</b> (pszenica, żyto, rzepak) sieje się jesienią. Zimują na polu i dojrzewają latem. Dają
          wyższe plony niż jare, ale zajmują pole prawie rok.
        </li>
        <li>
          <b>Jare</b> (pszenica jara, jęczmień) sieje się wczesną wiosną, zbiera latem. Dobre, gdy jesienią
          nie zdążysz z siewem.
        </li>
        <li>
          <b>Rzepak</b> ma najwcześniejszy siew (sierpień). Trzeba zaorać ściernisko zaraz po żniwach.
        </li>
        <li>
          <b>Kukurydza</b> potrzebuje ciepła, więc siej ją po {md(c.crop('corn').sowWindow[0])}. Dojrzewa
          jesienią.
        </li>
        <li>
          <b>Buraki i ziemniaki</b> dają duży tonaż i potrzebują osobnego miejsca w przechowalni (magazyn
          okopowych).
        </li>
        <li>
          Siew po terminie jest możliwy, ale plon spada o{' '}
          {(b.yield.lateSowPerDay * 100).toLocaleString('pl-PL')}% za każdy dzień spóźnienia (najwyżej o
          połowę).
        </li>
      </ul>
      <h3>Magazyn i sprzedaż</h3>
      <p>
        Zboża i rzepak trafiają do magazynu zbożowego, buraki i ziemniaki do przechowalni, siano i
        sianokiszonka do stodoły. Plon, który się nie zmieści, jedzie prosto do skupu po{' '}
        {pct(b.buildings.overflowSellFactor)} ceny. Okno wysyłki ostrzega, gdy brakuje miejsca. Ceny w skupie
        zmieniają się codziennie, a w żniwa spadają, więc opłaca się przechować zboże i sprzedać później.
      </p>
    </>
  );
}

function Calendar() {
  const c = content();
  const crops = c.crops.filter((x) => x.id !== 'grass');
  const sub = c.balance.subsidies;
  const fin = c.balance.finance;
  // co się dzieje w danym miesiącu (z danych upraw + stałe terminy)
  const rows = MONTHS.map((name, i) => {
    const m = i + 1;
    const mid = toDoy([m, 15]) - 1; // inWindow liczy dni roku od 0
    const first = toDoy([m, 1]) - 1;
    const last = toDoy([m, DAYS_IN_MONTH[i]!]) - 1;
    const sow = crops.filter(
      (x) =>
        inWindow(first, x.sowWindow[0], x.sowWindow[1]) ||
        inWindow(mid, x.sowWindow[0], x.sowWindow[1]) ||
        inWindow(last, x.sowWindow[0], x.sowWindow[1]),
    );
    const harvest = crops.filter((x) => estHarvest(x.id)?.[0] === m);
    const extra: string[] = [];
    if (fin.taxInstallments.some((t) => t[0] === m)) extra.push('rata podatku rolnego (15.)');
    if (m >= sub.window[0][0] && m <= sub.window[1][0]) extra.push('wniosek o dopłaty');
    if (sub.advanceDate[0] === m) extra.push('zaliczka dopłat');
    if (sub.finalDate[0] === m) extra.push('reszta dopłat');
    if (m === c.balance.land.leaseEndMonth) extra.push('koniec umów dzierżawy (1.)');
    if (m >= 5 && m <= 9) extra.push('koszenie łąk');
    if (m >= 8 && m <= 11) extra.push('orka po zbiorze, wapnowanie');
    if (m === 3 || m === 4) extra.push('orka i uprawa pod jare');
    return { name, sow, harvest, extra, temp: c.balance.climate.meanTempC[i]! };
  });
  return (
    <>
      <p>
        Orientacyjny kalendarz dla Lubelszczyzny. Terminy siewu wynikają z danych upraw, terminy zbioru są
        szacunkiem z przeciętnej pogody.
      </p>
      <table class="table">
        <thead>
          <tr>
            <th>Miesiąc</th>
            <th>Śr. temp.</th>
            <th>Siew</th>
            <th>Zbiór</th>
            <th>Inne</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td>
                <b>{r.name}</b>
              </td>
              <td>{r.temp} °C</td>
              <td class="small">{r.sow.map((x) => x.name).join(', ') || <span class="muted">—</span>}</td>
              <td class="small">{r.harvest.map((x) => x.name).join(', ') || <span class="muted">—</span>}</td>
              <td class="small">{r.extra.join(' · ') || <span class="muted">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Tip>
        Zima to czas na zakupy, budowę, naprawy maszyn i wapnowanie. Wiosną i w żniwa liczy się każdy dzień,
        więc wtedy przydaje się drugi kierowca albo pracownik sezonowy.
      </Tip>
    </>
  );
}

function Soil() {
  const a = content().balance.agronomy;
  const b = content().balance;
  return (
    <>
      <h3>Klasy gleby</h3>
      <p>
        Każda działka ma klasę bonitacyjną (szacunkową) od I (najlepsza) do VI. Klasa zmienia plon i cenę
        ziemi:
      </p>
      <table class="table">
        <thead>
          <tr>
            <th>Klasa</th>
            <th>Mnożnik plonu</th>
            <th>Cena ziemi / ha</th>
            <th>Typowe pH</th>
          </tr>
        </thead>
        <tbody>
          {(Object.keys(b.soilYieldFactor) as (keyof typeof b.soilYieldFactor)[]).map((k) => (
            <tr key={k}>
              <td>{k}</td>
              <td>×{b.soilYieldFactor[k]}</td>
              <td>{fmtMoney(b.land.pricePerHa[k as keyof typeof b.land.pricePerHa] ?? 0)}</td>
              <td>{a.phBySoil[k as keyof typeof a.phBySoil]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Płodozmian (przedplon)</h3>
      <p>Plon zależy od tego, co rosło na działce ostatnio:</p>
      <ul>
        <li>ta sama uprawa po sobie: ×{a.sameCrop}</li>
        <li>zboże po zbożu: ×{a.cerealAfterCereal}</li>
        <li>zboże po roślinie przerywającej (rzepak, buraki, ziemniaki): ×{a.cerealAfterBreak}</li>
        <li>rzepak, buraki lub ziemniaki po zbożu: ×{a.breakAfterCereal}</li>
        <li>kukurydza po kukurydzy: ×{a.cornAfterCorn}</li>
      </ul>
      <p>
        Okno siewu pokazuje wpływ przedplonu przy każdej uprawie, a karta działki pokazuje historię z
        ostatnich {a.historyYears} lat.
      </p>
      <Tip>Dobry układ to np. rzepak → pszenica ozima → jęczmień jary → buraki lub ziemniaki → pszenica.</Tip>
      <h3>Odczyn gleby (pH)</h3>
      <ul>
        <li>
          Każda uprawa ma zakres pH (tabela upraw). Poniżej zakresu plon spada o {pct(a.phLowPenalty)} na
          każdą jednostkę pH, powyżej o {pct(a.phHighPenalty)}.
        </li>
        <li>
          Nawożenie mineralne (−{a.fertilizeAcid}) i każdy zbiór (−{a.harvestAcid}) zakwaszają glebę.
        </li>
        <li>
          Wapnowanie: {a.limeTPerHa} t wapna/ha podnosi pH o {a.limeRaise} (najwyżej do {a.phMax}). Wapno
          kupisz w Sklepie rolniczym.
        </li>
        <li>
          Prawdziwe pH poznasz z <b>badania gleby</b> ({fmtMoney(a.soilTestCost)} za działkę, ważne{' '}
          {a.soilTestYears} lata). Zleć je na karcie działki.
        </li>
      </ul>
    </>
  );
}

function Meadow() {
  const m = content().balance.meadow;
  return (
    <>
      <p>
        Łąki i pastwiska się nie orze. Trawa rośnie sama, gdy jest ciepło (powyżej {m.baseTempC} °C), do ok.{' '}
        {m.maxTph} t siana/ha. Kosić można od {m.minMowTph} t/ha, a po skoszeniu trawa odrasta i da się zrobić
        kilka pokosów w roku.
      </p>
      <h3>Robienie siana krok po kroku</h3>
      <ol>
        <li>
          <b>Koszenie</b>: trawa leży w pokosie, wilgotność ok. {pct(m.startMoisture)}.
        </li>
        <li>
          <b>Przetrząsanie</b>: przyspiesza schnięcie. Można powtarzać.
        </li>
        <li>
          <b>Zgrabianie</b> w wały, wymagane przed prasowaniem.
        </li>
        <li>
          <b>Prasowanie</b>:
          <ul>
            <li>
              wilgotność do {pct(m.hayMaxMoisture)}: <b>siano</b> (kostki albo bele okrągłe),
            </li>
            <li>
              do {pct(m.haylageMaxMoisture)}: <b>sianokiszonka</b>, tylko bele okrągłe, które trzeba owinąć
              folią,
            </li>
            <li>bardziej mokrej trawy nie da się prasować, trzeba czekać na słońce.</li>
          </ul>
        </li>
        <li>
          <b>Owijanie</b> bel sianokiszonki: bez folii tracą {pct(m.unwrappedHaylageLossPerDay)} dziennie.
        </li>
        <li>
          <b>Zbiór bel</b> ładowaczem (TUR) i przyczepą do stodoły.
        </li>
      </ol>
      <h3>Pogoda a siano</h3>
      <ul>
        <li>
          Deszcz moczy pokos (+{pct(m.rainWetting)} wilgotności) i obniża jakość o {pct(m.rainQualityLoss)}.
        </li>
        <li>Leżenie też kosztuje: −{pct(m.lyingQualityLossPerDay)} jakości dziennie.</li>
        <li>Bele siana zostawione na deszczu tracą {pct(m.baleRainLossPerDay)} dziennie.</li>
        <li>Zimą trawa na łące powoli zamiera i wiosną odrasta.</li>
      </ul>
      <Tip>
        Przed koszeniem sprawdź prognozę: siano potrzebuje 3–4 dni bez deszczu. Gdy pogoda niepewna, zrób
        sianokiszonkę, bo wystarczy podsuszyć trawę.
      </Tip>
    </>
  );
}

function Animals() {
  const c = content();
  const a = c.balance.animals;
  const w = c.balance.workers;
  const feeds = c.commodities.filter((x) => x.feed);
  return (
    <>
      <p>
        Zwierzęta potrzebują miejsc w budynkach (kurnik, chlewnia, obora), paszy w magazynie i czasu na
        obsługę. Kupujesz je i zarządzasz nimi w panelu Zwierzęta (<kbd>A</kbd>).
      </p>
      <table class="table">
        <thead>
          <tr>
            <th>Zwierzę</th>
            <th>Cena</th>
            <th>Dawka dzienna / szt.</th>
            <th>Daje</th>
            <th>Koszty / dzień</th>
          </tr>
        </thead>
        <tbody>
          {c.animals.map((x) => {
            const f = x.fattening;
            const p = x.product;
            return (
              <tr key={x.id}>
                <td>
                  {x.icon} <b>{x.name}</b>
                </td>
                <td>{fmtMoney(x.price)}</td>
                <td class="small">
                  treściwa {x.ration.grain} kg
                  {x.ration.roughage > 0 && <> · objętościowa {x.ration.roughage} kg</>}
                </td>
                <td class="small">
                  {p &&
                    `${c.commodity(p.commodity).name.toLowerCase()} ${p.perDay.toLocaleString('pl-PL')} ${c.commodity(p.commodity).unit}/dzień, odbiór co ${p.collectEveryDays} dni`}
                  {f &&
                    `tucz ${f.startKg} → ${f.readyKg} kg (+${f.gainKgPerDay} kg/dzień, ok. ${Math.round((f.readyKg - f.startKg) / f.gainKgPerDay)} dni), sprzedaż jako żywiec`}
                  {x.manurePerDay > 0 && ` · obornik`}
                </td>
                <td class="small">
                  {fmtMoney(x.upkeepPerDay)} + obsługa {Math.round(x.laborHoursPerDay * 60 * 10) / 10} min
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h3>Żywienie</h3>
      <p>
        Zwierzęta jedzą codziennie z magazynu, zawsze najtańszą dostępną paszę. Paszę, której nie chcesz
        skarmiać (np. pszenicę na sprzedaż), możesz zablokować w panelu Zwierzęta.
      </p>
      <ul>
        <li>
          <b>Treściwa</b>:{' '}
          {feeds
            .filter((x) => x.feed!.group === 'grain')
            .map((x) => `${x.name.toLowerCase()} (${x.feed!.value})`)
            .join(', ')}
          .
        </li>
        <li>
          <b>Objętościowa</b> (krowy):{' '}
          {feeds
            .filter((x) => x.feed!.group === 'roughage')
            .map((x) => `${x.name.toLowerCase()} (${x.feed!.value})`)
            .join(', ')}
          .
        </li>
      </ul>
      <p class="small muted">W nawiasie: wartość paszowa względem 1 kg zboża lub siana.</p>
      <h3>Zdrowie i wydajność</h3>
      <ul>
        <li>
          Niedożywione zwierzęta chorują: zdrowie spada nawet o {a.healthLossUnfed} pkt dziennie. Przy pełnej
          dawce rośnie o {a.healthGainFed} pkt.
        </li>
        <li>Wydajność (mleko, jaja, przyrost) = najedzenie × (50% + 50% × zdrowie).</li>
        <li>
          Poniżej {a.sickHealth}% zdrowia zwierzęta zaczynają padać. Weterynarz przywraca zdrowie do{' '}
          {a.vetHealth}%.
        </li>
        <li>
          Obsługa: gospodarz ma {w.ownerAnimalHours} h dziennie na zwierzęta, a każdy oborowy dodaje ok.{' '}
          {w.workerAnimalHours} h. Gdy brakuje rąk do pracy, zdrowie stada spada.
        </li>
      </ul>
      <h3>Obornik</h3>
      <p>
        Zwierzęta dają obornik, który trafia na płytę obornikową (pojemność dają budynki). Rozrzuć go na pole
        przed siewem: zastępuje nawożenie i daje dopłatę z ekoschematu.
      </p>
      <Tip>
        Krowy dają stały dochód z mleka, ale potrzebują dużo siana lub sianokiszonki, więc warto mieć łąki.
        Tuczniki jedzą zboże z własnych pól, a śrutownik zamienia je na tańszą mieszankę paszową.
      </Tip>
    </>
  );
}

function Machines() {
  const b = content().balance;
  return (
    <>
      <h3>Zestaw i wysyłka</h3>
      <ul>
        <li>
          Większość zabiegów wymaga ciągnika i maszyny. Ciągnik musi mieć co najmniej tyle KM, ile wymaga
          maszyna. Nadwyżka mocy przyspiesza pracę (do +{pct(b.work.hpReserveBonusMax)}).
        </li>
        <li>Kombajn i niektóre maszyny są samojezdne.</li>
        <li>
          Okno wysyłki pokazuje czas dojazdu i pracy, zużycie paliwa i materiałów oraz ryzyko awarii, zanim
          zatwierdzisz.
        </li>
        <li>
          Czas pracy zależy od szerokości roboczej (liczba przejazdów), prędkości i nawrotów. Stare maszyny
          zawracają wolniej ({b.work.turnMinutes.old} min) niż nowe ({b.work.turnMinutes.new} min).
        </li>
        <li>
          Dojazd liczy się po drogach: asfaltem jedzie się najszybciej, gruntówką wolniej (×
          {b.work.dirtSpeedFactor}), miedzą najwolniej (×{b.work.offroadSpeedFactor}).
        </li>
      </ul>
      <h3>Kolejka zadań</h3>
      <p>
        Jeśli maszyna albo kierowca są zajęci, nowe zadanie ustawia się w kolejce i rusza, gdy się zwolnią.
        Lista zadań jest na dole ekranu i w panelu Zadania (<kbd>Z</kbd>). Zadanie można przyspieszyć za
        opłatą (⚡), a w czasie dojazdu jeszcze anulować.
      </p>
      <p>
        <b>Szybka wysyłka</b> w panelu Pola dodaje zadanie jednym kliknięciem, z domyślnym zestawem (wolna
        maszyna i ciągnik) i najwcześniej wolnym kierowcą. Przy siewie bierze uprawę wybraną nad listą.
      </p>
      <h3>Paliwo</h3>
      <p>
        Ciągniki tankują ze zbiornika na siedlisku. Gdy w zbiorniku zabraknie oleju, brakująca część jest
        kupowana na stacji, o {pct(b.fuel.stationPremium)} drożej. Olej hurtowo kupisz w Sklepie rolniczym, a
        większy zbiornik postawisz w panelu Budowa.
      </p>
      <h3>Zużycie i awarie</h3>
      <ul>
        <li>Każda godzina pracy obniża stan techniczny. Naprawa w panelu Maszyny przywraca go za opłatą.</li>
        <li>Ryzyko awarii rośnie ze słabym stanem, wiekiem i przebiegiem (motogodziny).</li>
        <li>Po awarii zestaw stoi, czeka na mechanika i płacisz za naprawę.</li>
        <li>
          Maszyny bez miejsca pod dachem (garaż, wiata) tracą {b.buildings.outdoorWearPerDay} pkt stanu
          dziennie.
        </li>
        <li>
          Staranny kierowca rzadziej psuje sprzęt, szybki krócej pracuje w polu. Umiejętności „Mechanizacja”
          też zmniejszają awaryjność.
        </li>
      </ul>
      <h3>Zakup i sprzedaż</h3>
      <p>
        Nowe maszyny kupisz w Salonie maszyn (<kbd>C</kbd>), od polskich klasyków po nowoczesne zachodnie
        marki. Na giełdzie używanych są tańsze egzemplarze od handlarzy i sąsiadów, każdy z innym stanem i
        przebiegiem. Nowa maszyna przyjeżdża po ok. {b.delivery.machineHours} h, materiały po{' '}
        {b.delivery.materialsHours} h.
      </p>
    </>
  );
}

function Buildings() {
  const c = content();
  const PROV: Record<string, string> = {
    machineSlots: 'miejsca na maszyny',
    grain: 't zboża',
    roots: 't okopowych',
    hay: 't siana',
    fuel: 'l ON',
    hens: 'kur',
    pigs: 'tuczników',
    cows: 'krów',
    manure: 't obornika',
  };
  return (
    <>
      <p>
        Budynki stawiasz na placu siedliska (panel Budowa, <kbd>B</kbd>): wybierz budynek, kliknij miejsce na
        placu, <kbd>R</kbd> obraca. Budowa trwa kilka dni, a każdy budynek ma roczny koszt utrzymania i
        ubezpieczenia.
      </p>
      <table class="table">
        <thead>
          <tr>
            <th>Budynek</th>
            <th>Cena</th>
            <th>Daje</th>
          </tr>
        </thead>
        <tbody>
          {c.buildings.map((x) => (
            <tr key={x.id}>
              <td>{x.name}</td>
              <td>{x.price ? fmtMoney(x.price) : 'na start'}</td>
              <td class="small">
                {Object.entries(x.provides ?? {})
                  .map(([k, v]) => `${v} ${PROV[k] ?? k}`)
                  .join(', ')}
                {x.process &&
                  `przerabia ${x.process.inputs.map((i) => c.commodity(i).name.toLowerCase()).join(' / ')} → ${x.process.outputs
                    .map((o) => c.commodity(o.commodity).name.toLowerCase())
                    .join(' + ')} (${x.process.ratePerDay} ${x.process.unitLabel}/dzień)`}
                {x.shop &&
                  `sprzedaje codziennie klientom (${Object.keys(x.shop.demand)
                    .map((k) => c.commodity(k).name.toLowerCase())
                    .join(', ')}) o ${pct(x.shop.premium - 1)} drożej niż skup`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Przetwórstwo</h3>
      <p>
        Przetwórnie pracują same: co dzień biorą surowiec z magazynu i oddają produkt, a płacisz za energię i
        opakowania. W panelu Budowa możesz wstrzymać przetwórnię albo wybrać surowiec (np. które zboże iść na
        śrutę). Produkty sprzedasz w skupie albo w sklepie przy gospodarstwie.
      </p>
      <Tip>
        Makuch z tłoczni to wartościowa pasza treściwa, a ser z serowarni jest wart dużo więcej niż mleko.
      </Tip>
    </>
  );
}

function Land() {
  const b = content().balance;
  return (
    <>
      <h3>Kupno</h3>
      <p>
        Sąsiedzi co jakiś czas wystawiają działki na sprzedaż. Takie działki widać na warstwie własności i na
        karcie działki. Działki przy Twoich polach są wystawiane częściej, co ułatwia ich później scalanie.
        Ceny zależą od klasy gleby i indeksu cen ziemi, który rośnie średnio ok. {pct(b.land.trendPerYear)}{' '}
        rocznie, ale się waha.
      </p>
      <h3>Dzierżawa</h3>
      <p>
        Niektóre działki są do dzierżawy na {b.land.leaseYears} lata, do 1 października. Czynsz płacisz z góry
        za rok. Gdy umowa wygaśnie, uprawa przechodzi na właściciela, więc zbierz plon przed końcem umowy.
        Dzierżawy nie można sprzedać ani scalić, ale można ją wcześniej wypowiedzieć (czynsz przepada).
      </p>
      <h3>Przetargi KOWR</h3>
      <p>
        Co ok. {b.village.tenderEveryDays} dni Krajowy Ośrodek ogłasza przetarg na działkę. Oferty składa się
        w kopertach przez {b.village.tenderDays} dni i wygrywa najwyższa. Przy pierwszej ofercie wpłacasz
        wadium ({pct(b.village.tenderDepositShare)} ceny wywoławczej). Wraca, gdy przegrasz, a przepada, gdy
        wygrasz i nie dopłacisz reszty. Sąsiedzi z przyległą ziemią licytują wyżej.
      </p>
      <h3>Sprzedaż</h3>
      <p>
        Własną działkę możesz sprzedać sąsiadowi za ok. {pct(b.land.sellToNpcFactor)} jej wartości. Działki z
        siedliskiem nie da się sprzedać.
      </p>
      <h3>Sąsiedzi</h3>
      <p>
        We wsi gospodaruje {b.village.farmers} sąsiadów. Jedni powiększają gospodarstwa, inni stopniowo
        przechodzą na emeryturę i częściej sprzedają albo wydzierżawiają ziemię. Lista jest w panelu Wieś (
        <kbd>O</kbd>).
      </p>
    </>
  );
}

function Money() {
  const b = content().balance;
  const s = b.subsidies;
  return (
    <>
      <h3>Skup</h3>
      <p>
        W Skupie (<kbd>S</kbd>) sprzedajesz plony po dzisiejszej cenie. Wykres pokazuje ceny z dwóch lat, a
        strzałka pokazuje zmianę w ciągu tygodnia. Mleko i jaja sprzedają się same przy odbiorze.
      </p>
      <h3>Dopłaty obszarowe</h3>
      <ul>
        <li>
          Wniosek składasz w panelu Bank i dopłaty między {md(s.window[0])} a {md(s.window[1])}. Trzeba mieć
          co najmniej {s.minHa} ha.
        </li>
        <li>
          Stawki: podstawowa {fmtMoney(s.basicPerHa)}/ha, redystrybucyjna {fmtMoney(s.redistributivePerHa)}/ha
          (do {s.redistributiveMaxHa} ha), ekoschemat za obornik {fmtMoney(s.ecoManurePerHa)}/ha.
        </li>
        <li>
          Zaliczka {pct(s.advanceShare)} przychodzi {md(s.advanceDate)}, reszta {md(s.finalDate)}.
        </li>
        <li>Działka, na której w danym roku nie wykonano żadnego zabiegu, nie dostaje dopłaty.</li>
      </ul>
      <h3>Kredyty</h3>
      <ul>
        <li>
          {b.loans.working.name}: {pct(b.loans.working.rate)} rocznie, na {b.loans.working.minMonths}–
          {b.loans.working.maxMonths} mies. Dobry na nasiona i nawozy przed sezonem.
        </li>
        <li>
          {b.loans.investment.name}: {pct(b.loans.investment.rate)} rocznie, na {b.loans.investment.minMonths}
          –{b.loans.investment.maxMonths} mies. Na ziemię, maszyny i budynki.
        </li>
        <li>
          Zdolność kredytowa to ok. {pct(b.loans.capacityFactor)} majątku (ziemia, maszyny, budynki, stado)
          minus obecne długi. Wcześniejsza spłata kosztuje {pct(b.loans.earlyFee)} prowizji.
        </li>
        <li>
          Ujemne saldo konta jest możliwe, ale kosztuje: {pct(b.loans.overdraftRate)} rocznie odsetek karnych.
        </li>
      </ul>
      <h3>Koszty stałe</h3>
      <ul>
        <li>
          Podatek rolny: ok. {fmtMoney(b.finance.agriTaxPerHaYear)}/ha rocznie od ziemi na własność, płatny w
          4 ratach ({b.finance.taxInstallments.map((t) => md(t)).join(', ')}).
        </li>
        <li>Utrzymanie budynków, pensje pracowników, czynsze dzierżawne, utrzymanie zwierząt.</li>
        <li>Gotówka na koncie daje {pct(b.finance.interestRatePerYear)} odsetek rocznie.</li>
      </ul>
      <p>
        Przychody, koszty i majątek widać w panelu Finanse (<kbd>F</kbd>).
      </p>
    </>
  );
}

function People() {
  const w = content().balance.workers;
  return (
    <>
      <h3>Pracownicy</h3>
      <ul>
        <li>Na początku jedynym kierowcą jesteś Ty, więc w danej chwili pracuje jeden zestaw.</li>
        <li>
          <b>Kierowca</b> pozwala pracować kilkoma zestawami naraz. Może być stały (pensja{' '}
          {fmtMoney(w.permanentWage[0])}–{fmtMoney(w.permanentWage[1])}/mies.) albo sezonowy (dniówka{' '}
          {fmtMoney(w.seasonalDailyWage[0])}–{fmtMoney(w.seasonalDailyWage[1])}, na {w.seasonalDays[0]}–
          {w.seasonalDays[1]} dni).
        </li>
        <li>
          <b>Oborowy</b> zajmuje się zwierzętami (ok. {w.workerAnimalHours} h dziennie).
        </li>
        <li>
          Kandydaci różnią się szybkością i starannością. Lista odświeża się co {w.refreshDays} dni.
          Zwolnienie stałego pracownika kosztuje odprawę.
        </li>
      </ul>
      <h3>Rozwój gospodarza</h3>
      <p>
        Za prace polowe (zależnie od hektarów) i sprzedaż zbierasz doświadczenie. Każdy poziom daje punkt do
        drzewka rozwoju (<kbd>U</kbd>) z gałęziami Mechanizacja, Agronomia, Hodowla i Handel: szybsza praca,
        mniej awarii, wyższe plony, rzadsze upadki zwierząt, lepsze ceny, tańsze materiały i kredyty.
      </p>
      <h3>Poziomy trudności</h3>
      <ul>
        {Object.values(content().balance.difficulty).map((d) => (
          <li key={d.name}>
            <b>{d.name}</b>: start {fmtMoney(d.startCash)}, plony ×{d.yield}, ceny sprzedaży ×{d.sellPrice}
          </li>
        ))}
      </ul>
    </>
  );
}

function Keys() {
  return (
    <>
      <h3>Ogólne</h3>
      <table class="table">
        <tbody>
          <tr>
            <td>
              <kbd>Spacja</kbd>
            </td>
            <td>pauza / wznów</td>
          </tr>
          <tr>
            <td>
              <kbd>1</kbd>–<kbd>{SPEEDS.length - 1}</kbd>
            </td>
            <td>
              prędkość{' '}
              {SPEEDS.filter((x) => x > 0)
                .map((x) => `×${x}`)
                .join(' / ')}
            </td>
          </tr>
          <tr>
            <td>
              <kbd>Ctrl</kbd>+<kbd>S</kbd>
            </td>
            <td>zapisz grę</td>
          </tr>
          <tr>
            <td>
              <kbd>Esc</kbd>
            </td>
            <td>zamknij okno / panel / zaznaczenie</td>
          </tr>
          <tr>
            <td>
              <kbd>+</kbd> <kbd>−</kbd>
            </td>
            <td>przybliż / oddal mapę</td>
          </tr>
          <tr>
            <td>
              <kbd>H</kbd>
            </td>
            <td>pokaż siedlisko</td>
          </tr>
          <tr>
            <td>
              <kbd>L</kbd>
            </td>
            <td>następna warstwa mapy</td>
          </tr>
          <tr>
            <td>
              <kbd>R</kbd>
            </td>
            <td>obrót budynku (w trybie budowy)</td>
          </tr>
          <tr>
            <td>
              <kbd>Shift</kbd> + klik
            </td>
            <td>zaznaczanie wielu działek</td>
          </tr>
          <tr>
            <td>prawy klik</td>
            <td>menu działki</td>
          </tr>
        </tbody>
      </table>
      <h3>Panele</h3>
      <table class="table">
        <tbody>
          {PANELS.map((p) => (
            <tr key={p.id}>
              <td>
                <kbd>{p.key}</kbd>
              </td>
              <td>{p.name}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

const BODIES: Record<SectionId, () => preact.JSX.Element> = {
  start: Start,
  field: Field,
  crops: Crops,
  calendar: Calendar,
  soil: Soil,
  meadow: Meadow,
  animals: Animals,
  machines: Machines,
  buildings: Buildings,
  land: Land,
  money: Money,
  people: People,
  keys: Keys,
};

export function HelpPanel() {
  const [sec, setSec] = useState<SectionId>('start');
  const Body = BODIES[sec];
  return (
    <div class="help-body">
      <nav class="help-nav">
        {SECTIONS.map(([id, name]) => (
          <button key={id} class={`small ${sec === id ? 'primary' : ''}`} onClick={() => setSec(id)}>
            {name}
          </button>
        ))}
      </nav>
      <Body />
      <p class="small muted" style={{ marginTop: '14px' }}>
        Samouczek możesz uruchomić od nowa w{' '}
        <button class="link" onClick={() => (ui.panel.value = 'settings')}>
          Ustawieniach
        </button>
        .
      </p>
    </div>
  );
}
