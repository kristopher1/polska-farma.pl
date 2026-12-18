import { Simulation } from '../core';
import { migrate } from '../core/migrations';
import { newGame, type NewGameOptions } from '../core/newGame';
import type { GameState } from '../core/state';
import { indexWorld } from '../core/world';
import { sound } from '../audio/sound';
import { MapRenderer } from '../render/MapRenderer';
import { fmtMoney } from '../core/ctx';
import { OP_NAMES } from '../core/systems/jobs';
import { GameLoop } from './loop';
import { bump, bumpSoft, env, floater, toast, ui } from './store';
import { applyTheme } from '../ui/theme';

const AUTOSAVE_SLOT = 'autozapis';
const AUTOSAVE_MS = 60_000;
let loop: GameLoop | null = null;
let autosaveTimer: number | null = null;

export function createNewGame(opts: Omit<NewGameOptions, 'seed'>): void {
  const content = env.content!,
    world = indexWorld(env.world!);
  const seed = (Math.random() * 2 ** 32) >>> 0; // ziarno losujemy raz – dalej wszystko deterministyczne
  const state = newGame(content, world, { ...opts, seed });
  start(state, AUTOSAVE_SLOT);
}

export async function loadSlot(slot: string): Promise<void> {
  const raw = await env.repos!.saves.load(slot);
  if (!raw) throw new Error('Nie znaleziono zapisu.');
  const state = migrate(raw, env.content!, indexWorld(env.world!));
  start(state, slot === 'prototyp' ? AUTOSAVE_SLOT : slot);
}

export async function importFile(file: File): Promise<void> {
  const text = await file.text();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Plik nie jest prawidłowym zapisem JSON.');
  }
  const state = migrate(raw, env.content!, indexWorld(env.world!));
  start(state, AUTOSAVE_SLOT);
  toast('Zaimportowano zapis gry.', 'good');
}

export function exportSave(): void {
  const s = env.game?.sim.state;
  if (!s) return;
  const blob = new Blob([JSON.stringify(s)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `polska-farma-${s.meta.farmName.replace(/[^\p{L}\p{N}]+/gu, '_')}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export async function saveNow(silent = false): Promise<void> {
  const g = env.game;
  if (!g) return;
  try {
    await env.repos!.saves.save(g.slot, g.sim.state);
    if (!silent) toast('Zapisano grę.', 'good');
  } catch (e) {
    toast((e as Error).message, 'bad');
  }
}

function start(state: GameState, slot: string): void {
  stop();
  const content = env.content!;
  content.setNameSet(state.settings.nameSet);
  applyTheme(state.settings.theme);
  const sim = new Simulation(state, content, indexWorld(env.world!));
  env.game = { sim, renderer: null, slot };
  ui.selected.value = null;
  ui.panel.value = null;
  ui.phase.value = 'playing';
  wireEvents(sim);
}

/** Wywoływane przez komponent mapy, gdy jego kontener jest w DOM. */
export async function mountRenderer(host: HTMLElement): Promise<void> {
  const g = env.game;
  if (!g || g.renderer) return;
  const r = await MapRenderer.create(host, g.sim);
  g.renderer = r;
  r.setLayer(ui.layer.value);
  r.setGfx(ui.gfx.value);
  r.onParcelClick = (id, shift) => {
    ui.context.value = null;
    if (shift && id) {
      // Shift + klik: dodaj/usuń działkę z zaznaczenia wielu
      const cur = new Set(
        ui.multi.value.length ? ui.multi.value : ui.selected.value ? [ui.selected.value] : [],
      );
      if (cur.has(id)) cur.delete(id);
      else cur.add(id);
      ui.multi.value = [...cur];
      ui.selected.value = null;
      r.select(null);
      r.setMulti(cur);
      sound.play('step');
      return;
    }
    if (ui.multi.value.length) {
      ui.multi.value = [];
      r.setMulti([]);
    }
    ui.selected.value = id;
    r.select(id);
    if (id) sound.play('click');
  };
  r.onParcelContext = (id, x, y) => {
    ui.context.value = id ? { parcelId: id, x, y } : null;
  };
  r.onHover = (id) => (ui.hovered.value = id);
  r.onBuildClick = (c, rr) => {
    const b = ui.build.value;
    if (!b) return;
    if (run({ type: 'PlaceBuilding', defId: b.defId, c, r: rr, rot: b.rot })) {
      sound.play('coin');
      setBuildMode(null);
    }
  };
  r.onBuildCancel = () => setBuildMode(null);
  r.onBuildingClick = (id) => {
    ui.building.value = id;
    ui.panel.value = 'build';
    sound.play('click');
  };
  loop = new GameLoop(g.sim, (alpha, ticked) => {
    r.frame(alpha);
    if (ticked) {
      bumpSoft();
      const st = g.sim.state;
      const rain = st.weather.kind === 'storm' ? 1 : st.weather.kind === 'rain' ? 0.7 : 0;
      const working = st.jobs.filter((j) => j.data.kind === 'field' && j.start <= st.clock.tick).length;
      sound.setAmbience(rain, st.clock.speed > 0 ? working : 0);
    }
  });
  loop.start();
  autosaveTimer = window.setInterval(() => void saveNow(true), AUTOSAVE_MS);
  window.addEventListener('beforeunload', onUnload);
}

function onUnload(): void {
  void saveNow(true);
}

export function stop(): void {
  loop?.stop();
  loop = null;
  if (autosaveTimer !== null) clearInterval(autosaveTimer);
  autosaveTimer = null;
  window.removeEventListener('beforeunload', onUnload);
  env.game?.renderer?.destroy();
  env.game = null;
}

export async function quitToMenu(): Promise<void> {
  await saveNow(true);
  stop();
  ui.phase.value = 'menu';
}

/** UI, dźwięk i efekty reagują wyłącznie na zdarzenia z rdzenia. */
function wireEvents(sim: Simulation): void {
  const b = sim.bus;
  b.onAny(() => bumpSoft());
  b.on('MoneyChanged', (e) => {
    if (Math.abs(e.amount) >= 1)
      floater(`${e.amount > 0 ? '+' : '−'}${fmtMoney(Math.abs(e.amount))}`, e.amount > 0);
    if (Math.abs(e.amount) >= 50) sound.play(e.amount > 0 ? 'coin' : 'spend');
  });
  b.on('JobStarted', (e) => {
    const j = sim.state.jobs.find((x) => x.id === e.jobId);
    if (j?.data.kind === 'field' && j.start <= sim.state.clock.tick) sound.play('engine');
  });
  b.on('JobCompleted', () => sound.play('done'));
  b.on('Reminder', (e) => {
    toast(`📝 ${e.text}`, 'bad');
    sound.play('error');
  });
  b.on('DayStarted', () => {
    if (sim.state.weather.kind === 'storm') sound.play('thunder');
  });
  b.on('CropHarvested', () => sound.play('harvest'));
  b.on('CropHarvested', (e) =>
    toast(
      `Zbiór: ${e.amount.toLocaleString('pl-PL')} t${e.sold ? ` sprzedane za ${fmtMoney(e.value)}` : ' w magazynie'}.`,
      'good',
    ),
  );
  b.on('FieldOperationCompleted', (e) => {
    if (e.op !== 'harvest')
      toast(`${OP_NAMES[e.op]} zakończona – działka ${sim.world.parcel(e.parcelId).nr}.`, 'good');
  });
  b.on('DeliveryArrived', (e) => toast(`Dostawa: ${e.label}.`, 'good'));
  b.on('CropStageChanged', (e) => {
    if (e.stage === 5)
      toast(`Działka ${sim.world.parcel(e.parcelId).nr}: uprawa dojrzała – czas na zbiór!`, 'good');
  });
  b.on('AnimalsReady', (e) =>
    toast(`Tuczniki gotowe do sprzedaży (${e.count} szt.) – panel Zwierzęta.`, 'good'),
  );
  b.on('AnimalsDied', (e) =>
    toast(`Padło ${e.count} szt. – sprawdź paszę i zdrowie (panel Zwierzęta).`, 'bad'),
  );
  b.on('MachineBrokeDown', (e) => {
    sound.play('error');
    const m = sim.state.machines[e.machineId];
    toast(
      `Awaria: ${m ? sim.content.machineName(m.defId) : 'maszyna'} – przestój i naprawa ${fmtMoney(e.cost)}.`,
      'bad',
    );
  });
  b.on('ParcelBought', () => env.game?.renderer?.select(ui.selected.value));
}

/** Włącza / wyłącza tryb budowy (stan UI + renderer). */
export function setBuildMode(mode: { defId: string; rot: 0 | 1 } | null): void {
  ui.build.value = mode;
  env.game?.renderer?.setBuildMode(mode);
}

/** Wykonuje komendę i pokazuje błąd walidacji jako komunikat. */
export function run(cmd: Parameters<Simulation['execute']>[0]): boolean {
  const g = env.game;
  if (!g) return false;
  sound.unlock();
  const r = g.sim.execute(cmd);
  g.renderer?.invalidate();
  if (!r.ok) {
    toast(r.error, 'bad');
    sound.play('error');
  }
  bump();
  return r.ok;
}
