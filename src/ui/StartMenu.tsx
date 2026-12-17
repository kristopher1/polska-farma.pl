import { desktopBridge } from '../data-access/FileSaveRepository';
import { useEffect, useState } from 'preact/hooks';
import { env, toast, ui } from '../app/store';
import { importFile, loadSlot } from '../app/session';
import type { SaveMeta } from '../data-access/SaveRepository';
import { formatDate } from '../core/time';
import { fmtMoney } from './format';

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
          🌾 Polska <span>Farma</span>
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
        <p class="tiny muted">
          Dane: GUGiK (geoportal.gov.pl), BDOT10k, EGiB · klasy gleb szacunkowe · wersja {__APP_VERSION__}
          {desktopBridge() ? ' · Windows (zapisy w %APPDATA%\\PolskaFarma)' : ''}
        </p>
      </div>
    </div>
  );
}
