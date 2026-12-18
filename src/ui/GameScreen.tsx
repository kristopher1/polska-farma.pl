import { ContextMenu } from './ContextMenu';
import { MultiCard } from './MultiCard';
import { Tutorial } from './Tutorial';
import { useEffect, useRef } from 'preact/hooks';
import { env, ui, useGameVersion } from '../app/store';
import { mountRenderer, run, saveNow, setBuildMode } from '../app/session';
import { LAYER_NAMES, type MapLayer } from '../render/colors';
import { SPEEDS } from '../core/time';
import { TopBar } from './TopBar';
import { ParcelCard } from './ParcelCard';
import { DispatchModal } from './DispatchModal';
import { Jobs, Panel, PANELS } from './Panels';
import { SpeedRail } from './SpeedRail';
import { Icon } from './Icon';
import { Minimap } from './Minimap';
import { fmtHa } from './format';

function MapHost() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) void mountRenderer(ref.current);
  }, []);
  return <div ref={ref} class="map-host" />;
}

function LayerBar() {
  const set = (l: MapLayer) => {
    ui.layer.value = l;
    env.game?.renderer?.setLayer(l);
  };
  return (
    <div class="layerbar card">
      <span class="lb-title">
        <Icon name="layers" size={16} />
      </span>
      {(Object.keys(LAYER_NAMES) as MapLayer[]).map((l) => (
        <button key={l} class={ui.layer.value === l ? 'active' : ''} onClick={() => set(l)}>
          {LAYER_NAMES[l]}
        </button>
      ))}
      <span class="sep" />
      <button class="lb-ico" title="Przybliż (+)" onClick={() => env.game?.renderer?.zoomBy(1.4)}>
        <Icon name="plus" size={16} />
      </button>
      <button class="lb-ico" title="Oddal (−)" onClick={() => env.game?.renderer?.zoomBy(1 / 1.4)}>
        <Icon name="minus" size={16} />
      </button>
      <button
        class="lb-ico"
        title="Siedlisko (H)"
        onClick={() => env.game?.renderer?.focus(env.world!.farm.center, 1.6)}
      >
        <Icon name="home" size={16} />
      </button>
    </div>
  );
}

/** Pasek podpowiedzi w trybie budowy. */
function BuildHint() {
  const b = ui.build.value;
  if (!b || !env.game) return null;
  const def = env.game.sim.content.building(b.defId);
  return (
    <div class="build-hint card">
      🏗 <b>{def.name}</b> – kliknij na placu siedliska · <kbd>R</kbd> obróć · <kbd>Esc</kbd> / PPM anuluj
      <button class="small" onClick={() => setBuildMode({ ...b, rot: b.rot ? 0 : 1 })}>
        ⟳ Obróć
      </button>
      <button class="small danger" onClick={() => setBuildMode(null)}>
        Anuluj
      </button>
    </div>
  );
}

function Hover() {
  useGameVersion();
  const id = ui.hovered.value;
  if (!id || !env.game || id === ui.selected.value) return null;
  const wp = env.game.sim.world.parcel(id);
  const st = env.game.sim.state.parcels[id]!;
  return (
    <div class="hover-tip">
      Działka <b>{wp.nr}</b> · {fmtHa(wp.areaHa)} · kl. {wp.soil}
      {st.owner === 'player' ? ' · Twoja' : st.forSale ? ` · na sprzedaż` : ''}
      {st.crop ? ` · ${env.game.sim.content.crop(st.crop.cropId).name}` : ''}
    </div>
  );
}

export function Toasts() {
  return (
    <div class="toasts">
      {ui.toasts.value.map((t) => (
        <div key={t.id} class={`toast ${t.kind}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

/** Skróty klawiszowe. */
function useKeys() {
  useEffect(() => {
    const layers = Object.keys(LAYER_NAMES) as MapLayer[];
    const on = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const g = env.game;
      if (!g) return;
      if (e.ctrlKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveNow();
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        run({ type: 'SetSpeed', speed: g.sim.state.clock.speed === 0 ? 1 : 0 });
        return;
      }
      const n = Number(e.key);
      if (n >= 1 && n < SPEEDS.length) {
        run({ type: 'SetSpeed', speed: SPEEDS[n]! });
        return;
      }
      if (ui.build.value && e.key.toLowerCase() === 'r') {
        setBuildMode({ ...ui.build.value, rot: ui.build.value.rot ? 0 : 1 });
        return;
      }
      if (e.key === 'Escape') {
        if (ui.build.value) setBuildMode(null);
        else if (ui.context.value) ui.context.value = null;
        else if (ui.dispatch.value) ui.dispatch.value = null;
        else if (ui.multi.value.length) {
          ui.multi.value = [];
          g.renderer?.setMulti([]);
        } else if (ui.panel.value) ui.panel.value = null;
        else {
          ui.selected.value = null;
          g.renderer?.select(null);
        }
        return;
      }
      if (e.key === '+' || e.key === '=') g.renderer?.zoomBy(1.4);
      else if (e.key === '-') g.renderer?.zoomBy(1 / 1.4);
      else if (e.key.toLowerCase() === 'h') g.renderer?.focus(env.world!.farm.center, 1.6);
      else if (e.key.toLowerCase() === 'l') {
        const next = layers[(layers.indexOf(ui.layer.value) + 1) % layers.length]!;
        ui.layer.value = next;
        g.renderer?.setLayer(next);
      } else {
        const p = PANELS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
        if (p) ui.panel.value = ui.panel.value === p.id ? null : p.id;
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
}

export function GameScreen() {
  useKeys();
  return (
    <div class="game">
      <MapHost />
      <TopBar />
      <SpeedRail />
      <Panel />
      <ParcelCard />
      <MultiCard />
      <ContextMenu />
      <Tutorial />
      <div class="bottom-left">
        <LayerBar />
        <Hover />
      </div>
      <div class="bottom-center">
        <Jobs compact />
      </div>
      <Minimap />
      <DispatchModal />
      <BuildHint />
      <footer class="attribution">
        Dane: GUGiK (geoportal.gov.pl), BDOT10k, EGiB · klasy gleb szacunkowe
      </footer>
    </div>
  );
}
