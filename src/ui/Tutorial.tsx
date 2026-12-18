import { useEffect } from 'preact/hooks';
import { env, ui, useGameVersion } from '../app/store';
import { run } from '../app/session';
import type { Simulation } from '../core';

/**
 * Samouczek: prowadzi od siedliska na pole 227 przez orkę, uprawę i siew.
 * Krok jest zapisany w stanie gry (komenda SetTutorial), więc przetrwa odświeżenie.
 * Kroki z warunkiem przechodzą dalej same, gdy gracz wykona czynność.
 */
interface Step {
  title: string;
  text: string;
  done?: (sim: Simulation, home: string) => boolean;
  onEnter?: () => void;
}

const STEPS: Step[] = [
  {
    title: 'Witaj w Dworzyskach!',
    text:
      'To Twoje siedlisko – budynek gospodarczy na wschodnim końcu działki 227 (gmina Izbica). ' +
      'Masz ciągnik, podstawowy sprzęt i trzy wąskie pasy ziemi, razem 0,9 ha. Zaczynamy od wiosennych prac.',
    onEnter: () => env.game?.renderer?.focus(env.world!.farm.center, 1.6),
  },
  {
    title: 'Karta działki',
    text: 'Kliknij długi pas 227 w żółtej ramce – otworzy się karta działki z możliwymi zabiegami.',
    done: (sim, home) => ui.selected.value === home || sim.state.parcels[home]!.surface !== 'stubble',
  },
  {
    title: 'Orka',
    text: 'Na karcie kliknij „Orka”. W oknie sprawdź zestaw (ciągnik + pług), czas i paliwo, potem „Wyślij zestaw”.',
    done: (sim, home) =>
      sim.state.jobs.some((j) => j.data.kind === 'field' && j.data.parcelId === home) ||
      sim.state.parcels[home]!.surface !== 'stubble',
  },
  {
    title: 'Czas płynie',
    text:
      'Ciągnik jedzie z siedliska i orze pasami wzdłuż działki. Przyspiesz czas: ×30 (klawisz 4) ' +
      'albo przewiń „+1 d”. Spacja to pauza.',
    done: (sim, home) =>
      sim.state.parcels[home]!.surface !== 'stubble' && !sim.state.parcels[home]!.busyJobId,
  },
  {
    title: 'Uprawa przed siewem',
    text: 'Teraz brona: na karcie działki 227 kliknij „Uprawa”. Spulchniona gleba daje lepsze wschody.',
    done: (sim, home) => {
      const p = sim.state.parcels[home]!;
      return p.surface === 'cultivated' || p.surface === 'sown' || !!p.crop;
    },
  },
  {
    title: 'Siew',
    text:
      'Kliknij „Siew” i wybierz uprawę oznaczoną ✓ (teraz jest jej termin). ' +
      'Nasiona pszenicy masz w magazynie, inne kupisz w Sklepie rolniczym (K).',
    done: (sim, home) => !!sim.state.parcels[home]!.crop,
  },
  {
    title: 'Gotowe – gospodarz!',
    text:
      'Uprawa rośnie z temperaturą. Pulpit (G) podpowiada, co zrobić dalej, Sklep rolniczy (K) to nawozy i nasiona, Salon maszyn (C) – ciągniki i maszyny, ' +
      'Skup (S) – sprzedaż plonów. Shift + klik zaznacza kilka działek, prawy przycisk myszy otwiera menu działki. Powodzenia!',
  },
];

export function Tutorial() {
  useGameVersion();
  const g = env.game;
  const step = g?.sim.state.tutorial ?? null;
  const home = env.world?.startParcels[0] ?? '';
  const s = step !== null ? STEPS[step] : undefined;
  const sel = ui.selected.value;
  useEffect(() => {
    s?.onEnter?.();
  }, [step]);
  useEffect(() => {
    if (g && s?.done?.(g.sim, home)) run({ type: 'SetTutorial', step: step! + 1 });
  });
  if (!g || step === null || !s) return null;
  const last = step === STEPS.length - 1;
  void sel;
  return (
    <div class="tutorial card">
      <div class="row">
        <small class="muted">
          Samouczek · {step + 1}/{STEPS.length}
        </small>
        <button class="small" onClick={() => run({ type: 'SetTutorial', step: null })}>
          Pomiń
        </button>
      </div>
      <h3>{s.title}</h3>
      <p>{s.text}</p>
      {!s.done && (
        <button class="primary" onClick={() => run({ type: 'SetTutorial', step: last ? null : step + 1 })}>
          {last ? 'Zakończ' : 'Dalej'}
        </button>
      )}
      {s.done && <p class="small muted">⏳ Czekam, aż wykonasz ten krok…</p>}
    </div>
  );
}
