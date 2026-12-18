import { Logo } from './Icon';
import { desktopBridge } from '../data-access/FileSaveRepository';
import { useEffect, useState } from 'preact/hooks';
import { env, toast, ui } from '../app/store';
import { importFile, loadSlot } from '../app/session';
import type { SaveMeta } from '../data-access/SaveRepository';
import { formatDate } from '../core/time';
import { fmtMoney } from './format';

/** Wydania Windows na GitHubie – stałe nazwy plików wskazują zawsze najnowszą wersję. */
const RELEASES = 'https://github.com/kristopher1/polska-farma.pl/releases';

function DownloadWindows() {
  return (
    <div class="download-win">
      <a class="btn" href={`${RELEASES}/latest/download/PolskaFarma-instalator.exe`} rel="noopener">
        ⬇ Pobierz na Windows – graj offline
      </a>
      <p class="tiny muted">
        Instalator ok. 100 MB ·{' '}
        <a href={`${RELEASES}/latest/download/PolskaFarma-przenosna.exe`} rel="noopener">
          wersja przenośna bez instalacji
        </a>{' '}
        ·{' '}
        <a href={`${RELEASES}/latest`} target="_blank" rel="noopener">
          lista zmian
        </a>
        . Zapis z przeglądarki przeniesiesz: Ustawienia → Eksportuj do pliku, a w wersji Windows „Wczytaj
        zapis z pliku”.
      </p>
    </div>
  );
}

export function StartMenu() {
  const [saves, setSaves] = useState<SaveMeta[]>([]);
  useEffect(() => {
    void env.repos!.saves.list().then(setSaves);
  }, []);
  const onImport = (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) importFile(f).catch((err: Error) => toast(err.message, 'bad'));
  };
  return (
    <div class="screen">
      <div class="menu-card">
        <h1 class="logo">
          <Logo size={40} /> Polska <span>Farma</span>
        </h1>
        <p class="muted">Dworzyska · gmina Izbica · powiat krasnostawski</p>
        {saves.length > 0 && (
          <div class="saves">
            <h3>Zapisane gry</h3>
            {saves.map((s) => (
              <button
                key={s.slot}
                class="save-row"
                onClick={() => loadSlot(s.slot).catch((e: Error) => toast(e.message, 'bad'))}
              >
                <b>{s.farmName}</b>
                <span class="muted">
                  {s.schemaVersion === 0
                    ? 'import z prototypu'
                    : `${formatDate(s.tick)} · ${fmtMoney(s.cash)}`}
                </span>
              </button>
            ))}
          </div>
        )}
        <div class="actions col">
          <button class="primary big" onClick={() => (ui.phase.value = 'newgame')}>
            Nowa gra
          </button>
          <label class="btn">
            Wczytaj zapis z pliku (.json)
            <input type="file" accept=".json,application/json" hidden onChange={onImport} />
          </label>
        </div>
        {!desktopBridge() && <DownloadWindows />}
        <p class="tiny muted">
          Dane: GUGiK (geoportal.gov.pl), BDOT10k, EGiB · klasy gleb szacunkowe · wersja {__APP_VERSION__}
          {desktopBridge() ? ' · Windows (zapisy w %APPDATA%\\PolskaFarma)' : ''}
        </p>
      </div>
    </div>
  );
}
