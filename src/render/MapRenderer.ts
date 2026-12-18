import { Application, Container, Culler, Graphics, Text, Rectangle, Sprite, Texture } from 'pixi.js';
import { hashString } from '../core/rng';
import type { Simulation } from '../core';
import type { FieldJobData, Job } from '../core/state';
import { tickToDate } from '../core/time';
import type { Pt, WorldParcel } from '../core/world';
import { areaColor, hex, mix, PAL, parcelStyle, shade, type FillStyle, type MapLayer } from './colors';
import { boustrophedon, lerp, stripeSegments } from './passes';
import { WeatherFx } from './weatherFx';
import { pointAlong } from '../core/roads';
import { farmToParcelPath } from '../core/routes';
import { drawMachine, OP_AFTER_COLOR } from './machines';
import { pointInPolygon, yardCellAt, yardPoint, yardRect } from '../core/farmyard';
import { footprint, placementBlocker } from '../core/systems/buildings';
import { drawPad, drawRoof, drawShadow, drawSilo, drawTank, mapRoofColor, SHADOW_DIR } from './buildings';

interface ParcelView {
  wp: WorldParcel;
  g: Graphics;
  box: [number, number, number, number];
  /** Stała, drobna różnica odcienia – mozaika pól wygląda naturalnie, a nie jak z palety. */
  tone: number;
  key: string; // podpis ostatniego rysunku – rysujemy ponownie tylko przy zmianie
}

const MIN_SCALE = 0.12;
const MAX_SCALE = 14;

/**
 * Renderer mapy (PixiJS). Czyta stan symulacji i rysuje: tło BDOT10k, działki z teksturą stanu,
 * drogi, rowy, budynki, maszyny w ruchu. Nie zmienia stanu gry – kliknięcia zgłasza przez callback.
 */
export class MapRenderer {
  readonly app = new Application();
  private world = new Container();
  private bg = new Graphics();
  private parcelLayer = new Container();
  private overlay = new Graphics(); // postęp prac
  private roadsG = new Graphics();
  private buildingsG = new Graphics();
  /** Budynki gracza na placu siedliska i siatka budowy (tryb budowy). */
  private yardG = new Graphics();
  private yardLabels = new Container();
  private ghostG = new Graphics();
  private yardKey = '';
  private buildMode: { defId: string; rot: 0 | 1 } | null = null;
  private ghost: { c: number; r: number } | null = null;
  onBuildClick: (c: number, r: number) => void = () => {};
  onBuildCancel: () => void = () => {};
  onBuildingClick: (id: string) => void = () => {};
  private outlineG = new Graphics();
  private selectG = new Graphics();
  private machinesLayer = new Container();
  private labels = new Container();
  private night = new Graphics();
  /** Winieta: przyciemnione brzegi ekranu – głębia obrazu. */
  private vignette = new Sprite(vignetteTexture());
  readonly weatherFx = new WeatherFx();
  private lastFrameTime = performance.now();
  /** Zaznaczenie wielu działek (Shift + klik). */
  private multi = new Set<string>();
  onParcelContext: (id: string | null, x: number, y: number) => void = () => {};
  private views: ParcelView[] = [];
  private stripeCache = new Map<string, [Pt, Pt][]>();
  private machineViews = new Map<string, Container>();
  private layer: MapLayer = 'crops';
  private selected: string | null = null;
  private hovered: string | null = null;
  private lastMonth = -1;
  private lastScale = 0;
  /** Podpis obrysów (własność, przetargi, oferty) – obrysy przerysowujemy tylko po jego zmianie. */
  private outlineKey = '';
  /** Tick i czas ostatniego przeglądu działek (przegląd 11 tys. działek co klatkę był zbyt drogi). */
  private parcelsTick = -1;
  private parcelsAt = 0;
  /** Trasy pracy maszyn w polu (pasy wahadłowo) – liczone raz na zadanie. */
  private routeCache = new Map<string, { route: [Pt, Pt][]; total: number }>();
  /** Obszar świata, dla którego utworzono podpisy przy dużym przybliżeniu (podpisy tylko w pobliżu ekranu). */
  private labelsBox: [number, number, number, number] | null = null;
  private zoomTimer: number | null = null;
  onParcelClick: (id: string | null, shift: boolean) => void = () => {};
  onHover: (id: string | null) => void = () => {};

  private constructor(private readonly sim: Simulation) {}
  /** Scena wymaga ponownego narysowania w najbliższej klatce. */
  private dirty = true;
  private lastRenderedTick = -1;
  private lastCamera = '';
  private lastWeather = '';

  static async create(host: HTMLElement, sim: Simulation): Promise<MapRenderer> {
    const r = new MapRenderer(sim);
    await r.app.init({
      resizeTo: host,
      background: PAL.ground,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(2, window.devicePixelRatio || 1),
    });
    host.appendChild(r.app.canvas);
    // Rysowanie na żądanie: Pixi nie renderuje sceny co klatkę, tylko gdy coś się zmieniło
    // (kamera, stan działek, maszyny w ruchu, upływ czasu). Bezczynna mapa nie obciąża GPU.
    r.app.stop();
    r.app.renderer.on('resize', () => (r.dirty = true));
    r.build();
    r.bindInput(host);
    r.focus(sim.world.world.farm.center, 1.6);
    return r;
  }

  private build(): void {
    const w = this.sim.world.world;
    this.world.addChild(
      this.bg,
      this.parcelLayer,
      this.overlay,
      this.roadsG,
      this.buildingsG,
      this.yardG,
      this.outlineG,
      this.selectG,
      this.machinesLayer,
      this.labels,
      this.yardLabels,
      this.ghostG,
    );
    this.app.stage.addChild(this.world, this.night, this.weatherFx.g, this.vignette);
    for (const wp of w.parcels) {
      const g = new Graphics();
      g.cullable = true;
      this.parcelLayer.addChild(g);
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity;
      for (const [x, y] of wp.polygon) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
      this.views.push({
        wp,
        g,
        box: [x0, y0, x1, y1],
        tone: ((hashString(wp.id) % 1000) / 1000 - 0.5) * 0.12,
        key: '',
      });
    }
    this.drawStatic();
  }

  /** Warstwy statyczne: tło, działki sąsiednich obrębów, drogi, rowy, budynki. Przerysowywane przy zmianie pory roku i zoomu. */
  private drawStatic(): void {
    const w = this.sim.world.world;
    const month = tickToDate(this.sim.state.clock.tick).month;
    const s = this.world.scale.x || 1;
    const px = 1 / s;
    const bg = this.bg.clear();
    const b = w.bounds;
    const winter = month === 12 || month <= 2;
    bg.rect(b.minX - 2000, b.minY - 2000, b.maxX - b.minX + 4000, b.maxY - b.minY + 4000).fill(
      winter ? 0x4a5240 : PAL.ground,
    );
    // użytki z BDOT: wypełnienie + miękka krawędź (las – ciemny skraj, woda – jasny brzeg)
    for (const a of w.areas) {
      const col = areaColor(a.kind, month);
      const pts = a.polygon.flat();
      bg.poly(pts).fill(col);
      if (a.kind === 'forest') {
        bg.poly(pts).stroke({ width: Math.max(6, 6 * px), color: shade(col, -0.35), alpha: 0.55 });
        bg.poly(pts).stroke({ width: Math.max(1.5, 1.5 * px), color: shade(col, 0.25), alpha: 0.5 });
      } else if (a.kind === 'water')
        bg.poly(pts).stroke({ width: Math.max(2, 2 * px), color: 0x9fd2f5, alpha: 0.55 });
    }
    for (const c of w.contextParcels)
      bg.poly(c.polygon.flat()).stroke({ width: px, color: 0x000000, alpha: 0.18 });
    if (w.boundary) {
      bg.poly(w.boundary.flat()).stroke({ width: 6 * px, color: 0x000000, alpha: 0.2 });
      bg.poly(w.boundary.flat()).stroke({ width: 2 * px, color: 0xf4c34d, alpha: 0.55 });
    }

    // rowy i cieki: ciemniejszy brzeg + jasny nurt
    const rg = this.roadsG.clear();
    for (const ww of w.waterways)
      rg.poly(ww.flat(), false).stroke({
        width: Math.max(2.6, 2.6 * px),
        color: 0x1f4f7a,
        alpha: 0.8,
        cap: 'round',
      });
    for (const ww of w.waterways)
      rg.poly(ww.flat(), false).stroke({ width: Math.max(1.4, 1.2 * px), color: 0x5aa8e6, cap: 'round' });
    // drogi: obwódka (kontur), potem nawierzchnia, na głównych – jasna oś
    const roads = w.roads.map((r) => {
      const [cat, surf] = r.cls.split('|');
      const major = cat === 'krajowa' || cat === 'wojewódzka' || cat === 'powiatowa';
      const dirt = surf === 'gruntowa';
      return {
        pts: r.points.flat(),
        major,
        dirt,
        width: major ? 7 : cat === 'gminna' ? 5 : 3,
        color: dirt ? 0xb89a68 : major ? 0xe6e1d6 : 0xcac3b4,
      };
    });
    roads.sort((x, y) => x.width - y.width);
    const line = { cap: 'round', join: 'round' } as const;
    for (const r of roads)
      rg.poly(r.pts, false).stroke({
        ...line,
        width: Math.max(r.width + 2, (r.width > 3 ? 2.4 : 1.8) * px),
        color: r.dirt ? 0x5a4428 : 0x2a2c2a,
        alpha: r.dirt ? 0.55 : 0.75,
      });
    for (const r of roads)
      rg.poly(r.pts, false).stroke({ ...line, width: Math.max(r.width, 1.2 * px), color: r.color });
    for (const r of roads)
      if (r.major && s > 0.8)
        rg.poly(r.pts, false).stroke({
          ...line,
          width: Math.max(0.35, 0.8 * px),
          color: 0xffffff,
          alpha: 0.5,
        });

    // budynki z mapy: cień rzucony + dach dopasowany do obrysu (kierunek kalenicy wg dłuższego boku)
    const bgB = this.buildingsG.clear();
    const looks = w.buildings.map((bd) => ({ bd, look: mapRoofColor(bd.kind, hashString(bd.id)) }));
    for (const { bd, look } of looks) drawShadow(bgB, bd.polygon, look.height);
    bgB.fill({ color: 0x0a1206, alpha: 0.3 });
    const detail = s > 1.1;
    for (const { bd, look } of looks) {
      const farm = bd.id === w.farm.buildingId;
      drawRoof(bgB, bd.polygon, farm ? 0xb4552f : look.color, look.roof, {
        px,
        detail,
        chimney: look.roof === 'hip',
      });
      if (farm) bgB.poly(bd.polygon.flat()).stroke({ width: 2 * px, color: PAL.player, alpha: 0.9 });
    }
    this.lastMonth = month;
    this.dirty = true;
  }

  // ── siedlisko ──
  private yardSignature(): string {
    const st = this.sim.state;
    const t = st.clock.tick;
    const parts = (st.buildings ?? []).map((b) => {
      const job = b.jobId ? st.jobs.find((j) => j.id === b.jobId) : null;
      const pct = job ? Math.floor(((t - job.start) / Math.max(1, job.end - job.start)) * 20) : 20;
      return `${b.id}:${b.status}:${pct}`;
    });
    return `${parts.join(',')}|${this.buildMode ? 'B' : ''}|${Math.round(this.world.scale.x * 4)}`;
  }

  private drawYard(): void {
    const y = this.sim.world.world.farmyard;
    const g = this.yardG.clear();
    this.yardLabels.removeChildren().forEach((c) => c.destroy());
    this.dirty = true;
    if (!y) return;
    const s = this.world.scale.x || 1;
    const st = this.sim.state;
    if (this.buildMode) {
      // siatka: komórki pod budowę jasne, poza działką – brak
      g.poly(y.polygon.flat()).fill({ color: 0x000000, alpha: 0.25 });
      for (let r = 0; r < y.rows; r++)
        for (let c = 0; c < y.cols; c++)
          if (y.buildable[r * y.cols + c]) g.poly(yardRect(y, c, r, 1, 1).flat());
      g.fill({ color: 0xffffff, alpha: 0.06 }).stroke({ width: 0.6 / s, color: 0xffffff, alpha: 0.35 });
    } else {
      // plac: ubita nawierzchnia podwórza
      g.poly(y.polygon.flat()).fill({ color: 0x8a8070, alpha: 0.55 });
    }
    for (const b of st.buildings ?? []) {
      const def = this.sim.content.building(b.defId);
      if (def.fixed) continue; // dom z mapy rysuje warstwa statyczna
      const { w, h } = footprint(def, b.rot);
      const rect = yardRect(y, b.c, b.r, w, h);
      const ready = b.status === 'ready';
      const job = b.jobId ? st.jobs.find((j) => j.id === b.jobId) : null;
      const k = job
        ? Math.max(0, Math.min(1, (st.clock.tick - job.start) / Math.max(1, job.end - job.start)))
        : 1;
      const center = yardPoint(y, b.c + w / 2, b.r + h / 2);
      const px = 1 / s;
      const detail = s > 1.1;
      const height = def.round ? 9 : def.id.includes('tank') ? 2 : def.id === 'manure-pad' ? 0.8 : 5;
      if (ready) {
        // cień rzucony (na SE)
        if (def.round) {
          const rad = (Math.min(w, h) * y.cellM) / 2 - 0.3;
          const k = height * 0.35;
          g.circle(center[0] + SHADOW_DIR[0] * k, center[1] + SHADOW_DIR[1] * k, rad);
        } else drawShadow(g, rect, height);
        g.fill({ color: 0x0a1206, alpha: 0.3 });
      }
      if (def.round) {
        const rad = (Math.min(w, h) * y.cellM) / 2 - 0.3;
        if (ready) drawSilo(g, center, rad, hex(def.color), hex(def.roof), px);
        else {
          g.circle(center[0], center[1], rad).fill({ color: 0x9a968c, alpha: 0.5 });
          g.circle(center[0], center[1], rad * k).stroke({
            width: Math.max(0.3, 2 * px),
            color: hex(def.color),
          });
        }
      } else if (ready) {
        if (def.id.includes('tank')) {
          g.poly(rect.flat()).fill({ color: 0x9c978c, alpha: 0.8 }); // betonowa taca
          drawTank(g, rect, hex(def.color), px);
        } else if (def.id === 'manure-pad') drawPad(g, rect, px);
        else
          drawRoof(
            g,
            rect,
            hex(def.roof),
            def.id === 'machine-shed' || def.id === 'grain-store' ? 'gable' : w * h <= 9 ? 'hip' : 'gable',
            {
              px,
              detail,
            },
          );
      } else {
        // budowa: fundament, postęp ścian wzdłuż budynku, krokwie
        g.poly(rect.flat()).fill({ color: 0xb8b2a6, alpha: 0.65 });
        const done = yardRect(y, b.c, b.r, Math.max(0.01, w * k), h);
        g.poly(done.flat()).fill({ color: hex(def.color), alpha: 0.85 });
        if (detail)
          for (let i = 0.5; i < w * k; i += 0.5) {
            const p0 = yardPoint(y, b.c + i, b.r),
              p1 = yardPoint(y, b.c + i, b.r + h);
            g.moveTo(p0[0], p0[1]).lineTo(p1[0], p1[1]);
          }
        g.stroke({ width: Math.max(0.08, 0.6 * px), color: 0x6b4a2a, alpha: 0.8 });
      }
      if (!ready) g.poly(rect.flat()).stroke({ width: Math.max(0.25, 2 / s), color: 0xf2c94c, alpha: 0.9 });
      if (s > 1.2) {
        const t = new Text({
          text: ready ? def.name : `${def.name} · ${Math.round(k * 100)}%`,
          style: {
            fontFamily: 'Inter, Segoe UI, sans-serif',
            fontSize: 11,
            fontWeight: '600',
            fill: 0xffffff,
            stroke: { color: 0x0b0f14, width: 3 },
          },
        });
        t.anchor.set(0.5);
        t.scale.set(1 / s);
        t.position.set(center[0], center[1]);
        this.yardLabels.addChild(t);
      }
    }
    this.drawGhost();
  }

  private drawGhost(): void {
    const g = this.ghostG.clear();
    this.dirty = true;
    const y = this.sim.world.world.farmyard;
    if (!y || !this.buildMode || !this.ghost) return;
    const def = this.sim.content.building(this.buildMode.defId);
    const { w, h } = footprint(def, this.buildMode.rot);
    const ctx = { state: this.sim.state, content: this.sim.content, world: this.sim.world, events: [] };
    const okPlace = !placementBlocker(ctx, def.id, this.ghost.c, this.ghost.r, this.buildMode.rot);
    const s = this.world.scale.x || 1;
    g.poly(yardRect(y, this.ghost.c, this.ghost.r, w, h).flat())
      .fill({ color: okPlace ? 0x4caf50 : 0xe53935, alpha: 0.45 })
      .stroke({ width: 2 / s, color: okPlace ? 0x81c784 : 0xff8a80 });
  }

  /** Tryb budowy: budynek-widmo za kursorem, klik stawia (zgłasza przez onBuildClick). */
  setBuildMode(mode: { defId: string; rot: 0 | 1 } | null): void {
    this.buildMode = mode;
    if (!mode) this.ghost = null;
    this.yardKey = '';
    this.dirty = true;
  }

  private ghostAt(p: Pt): { c: number; r: number } | null {
    const y = this.sim.world.world.farmyard;
    if (!y || !this.buildMode) return null;
    const def = this.sim.content.building(this.buildMode.defId);
    const { w, h } = footprint(def, this.buildMode.rot);
    const cell = yardCellAt(y, p);
    // kursor w środku budynku
    return { c: cell.c - Math.floor((w - 1) / 2), r: cell.r - Math.floor((h - 1) / 2) };
  }

  private buildingAt(p: Pt): string | null {
    const y = this.sim.world.world.farmyard;
    if (!y || !pointInPolygon(p, y.polygon)) return null;
    const { c, r } = yardCellAt(y, p);
    for (const b of this.sim.state.buildings ?? []) {
      const { w, h } = footprint(this.sim.content.building(b.defId), b.rot);
      if (c >= b.c && c < b.c + w && r >= b.r && r < b.r + h) return b.id;
    }
    return null;
  }

  private stripes(wp: WorldParcel, spacing: number): [Pt, Pt][] {
    const k = wp.id + '|' + spacing;
    let s = this.stripeCache.get(k);
    if (!s) this.stripeCache.set(k, (s = stripeSegments(wp, spacing)));
    return s;
  }

  /** Rysuje działki, których wygląd się zmienił (podpis stanu). */
  private drawParcels(force = false): void {
    const st = this.sim.state;
    const d = tickToDate(st.clock.tick);
    const snow = st.weather.kind === 'snow' || (st.weather.tempC < -1 && (d.month === 12 || d.month <= 2));
    const s = this.world.scale.x;
    const cropColor = (id: string) => hex(this.sim.content.crop(id).color);
    const tenders = new Set((st.village?.tenders ?? []).map((t) => t.parcelId));
    // obrysy: 'p' własna, 'l' dzierżawa, 't' przetarg, 's' na sprzedaż
    const outlined: [ParcelView, string][] = [];
    for (const v of this.views) {
      const ps = st.parcels[v.wp.id];
      const style = parcelStyle(v.wp, ps, this.layer, cropColor, d.month, snow);
      const b = style.bales;
      const key = `${style.color}|${style.stripe}|${style.spacing}|${s > 0.6}|${this.layer}|${b ? `${b.color}${b.count}` : ''}`;
      if (force || key !== v.key) {
        v.key = key;
        this.dirty = true;
        const g = v.g.clear();
        const base = this.layer === 'crops' ? shade(style.color, v.tone) : style.color;
        g.poly(v.wp.polygon.flat()).fill(base);
        if (style.stripe !== null && s > 0.6 && this.textures) {
          for (const [a, b] of this.stripes(v.wp, style.spacing)) g.moveTo(a[0], a[1]).lineTo(b[0], b[1]);
          g.stroke({
            width: style.stripeWeight
              ? style.spacing * style.stripeWeight
              : Math.min(0.6, style.spacing * 0.35),
            color: style.stripe,
            alpha: style.stripeAlpha,
          });
        }
        if (b && s > 0.6) this.drawBales(g, v.wp, b);
        // miedza: miękka, ciemniejsza od pola linia zamiast czarnej kreski
        g.poly(v.wp.polygon.flat()).stroke({
          width: Math.max(0.2, 0.9 / s),
          color: shade(base, -0.45),
          alpha: 0.6,
        });
      }
      if (ps?.owner === 'player') outlined.push([v, ps.lease ? 'l' : 'p']);
      else if (tenders.has(v.wp.id)) outlined.push([v, 't']);
      else if (ps?.forSale && this.layer !== 'ownership') outlined.push([v, 's']);
    }
    const ok = `${s}|${outlined.map(([v, k]) => k + v.wp.id).join(',')}`;
    if (force || ok !== this.outlineKey) {
      this.outlineKey = ok;
      this.dirty = true;
      const og = this.outlineG.clear();
      for (const [v, k] of outlined) {
        const poly = v.wp.polygon.flat();
        if (k === 'p' || k === 'l')
          og.poly(poly).stroke({ width: 2.2 / s, color: k === 'l' ? PAL.leased : PAL.player, alpha: 0.95 });
        else if (k === 't') og.poly(poly).stroke({ width: 1.8 / s, color: 0xd94f8a, alpha: 0.9 });
        else og.poly(poly).stroke({ width: 1.4 / s, color: PAL.forSale, alpha: 0.7 });
      }
    }
    if (force) this.drawSelection();
  }

  /** Bele rozłożone równomiernie wzdłuż wałów (rysujemy najwyżej ~80 sztuk – reszta to tylko licznik). */
  private drawBales(g: Graphics, wp: WorldParcel, b: NonNullable<FillStyle['bales']>): void {
    const rows = this.stripes(wp, 6);
    const total = rows.reduce((a, [p, q]) => a + Math.hypot(q[0] - p[0], q[1] - p[1]), 0);
    const shown = Math.min(b.count, 80);
    if (!shown || total <= 0) return;
    const step = total / shown;
    let next = step / 2;
    let acc = 0;
    for (const [p, q] of rows) {
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      while (next <= acc + len) {
        const k = (next - acc) / len;
        const x = p[0] + (q[0] - p[0]) * k,
          y = p[1] + (q[1] - p[1]) * k;
        if (b.kind === 'round') g.circle(x, y, 0.75);
        else g.rect(x - 0.6, y - 0.3, 1.2, 0.6);
        next += step;
      }
      acc += len;
    }
    g.fill(b.color).stroke({ width: 0.12, color: 0x2a2410, alpha: 0.8 });
  }

  private drawSelection(): void {
    this.dirty = true;
    const s = this.world.scale.x;
    const g = this.selectG.clear();
    if (this.hovered && this.hovered !== this.selected) {
      g.poly(this.sim.world.parcel(this.hovered).polygon.flat())
        .fill({ color: 0xffffff, alpha: 0.12 })
        .stroke({ width: 1.5 / s, color: 0xffffff, alpha: 0.6 });
    }
    for (const id of this.multi)
      g.poly(this.sim.world.parcel(id).polygon.flat())
        .fill({ color: 0x7fd3ff, alpha: 0.22 })
        .stroke({ width: 2.5 / s, color: 0x7fd3ff });
    if (this.selected) {
      g.poly(this.sim.world.parcel(this.selected).polygon.flat())
        .fill({ color: 0xffffff, alpha: 0.18 })
        .stroke({ width: 3 / s, color: 0xffffff });
    }
  }

  private drawLabels(): void {
    this.dirty = true;
    this.labels.removeChildren().forEach((c) => c.destroy());
    const s = this.world.scale.x;
    this.labelsBox = null;
    if (s < 0.9) return;
    // przy dużym przybliżeniu podpisujemy wszystkie działki – ale tylko w pobliżu ekranu
    // (każdy podpis to osobna tekstura; tysiące podpisów zatykały pamięć i GPU)
    let box: [number, number, number, number] | null = null;
    if (s >= 3.5) {
      const vp = this.viewport();
      const mx = vp.x1 - vp.x0,
        my = vp.y1 - vp.y0;
      box = [vp.x0 - mx, vp.y0 - my, vp.x1 + mx, vp.y1 + my];
      this.labelsBox = box;
    }
    for (const v of this.views) {
      const ps = this.sim.state.parcels[v.wp.id];
      if (ps?.owner !== 'player' && v.wp.id !== this.selected && s < 3.5) continue;
      if (box && (v.box[2] < box[0] || v.box[0] > box[2] || v.box[3] < box[1] || v.box[1] > box[3])) continue;
      if (v.wp.landUse !== 'arable' && v.wp.landUse !== 'meadow') continue;
      const t = new Text({
        text: v.wp.nr,
        style: {
          fontFamily: 'Inter, Segoe UI, sans-serif',
          fontSize: 12,
          fill: 0xffffff,
          fontWeight: '700',
          stroke: { color: 0x000000, width: 3 },
        },
      });
      t.anchor.set(0.5);
      t.scale.set(1 / s);
      t.position.set(v.wp.centroid[0], v.wp.centroid[1]);
      t.rotation = ((v.wp.longAxisDeg > 90 ? v.wp.longAxisDeg - 180 : v.wp.longAxisDeg) * Math.PI) / 180;
      this.labels.addChild(t);
    }
  }

  // ── kamera ──
  focus(p: Pt, scale?: number): void {
    const sc = Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale ?? this.world.scale.x));
    this.world.scale.set(sc);
    this.world.position.set(this.app.screen.width / 2 - p[0] * sc, this.app.screen.height / 2 - p[1] * sc);
    this.zoomChanged();
  }
  private zoomAt(sx: number, sy: number, factor: number): void {
    const old = this.world.scale.x;
    const sc = Math.max(MIN_SCALE, Math.min(MAX_SCALE, old * factor));
    const wx = (sx - this.world.x) / old,
      wy = (sy - this.world.y) / old;
    this.world.scale.set(sc);
    this.world.position.set(sx - wx * sc, sy - wy * sc);
    this.zoomChanged();
  }
  private zoomChanged(): void {
    if (this.zoomTimer !== null) clearTimeout(this.zoomTimer);
    this.zoomTimer = window.setTimeout(() => {
      if (Math.abs(this.world.scale.x - this.lastScale) / (this.lastScale || 1) > 0.05) {
        this.lastScale = this.world.scale.x;
        this.drawStatic();
        this.drawParcels(true);
        this.drawLabels();
      }
    }, 120);
  }
  screenToWorld(sx: number, sy: number): Pt {
    const s = this.world.scale.x;
    return [(sx - this.world.x) / s, (sy - this.world.y) / s];
  }
  viewport(): { x0: number; y0: number; x1: number; y1: number } {
    const [x0, y0] = this.screenToWorld(0, 0);
    const [x1, y1] = this.screenToWorld(this.app.screen.width, this.app.screen.height);
    return { x0, y0, x1, y1 };
  }

  parcelAt(p: Pt): string | null {
    for (const v of this.views) {
      const b = v.box;
      if (p[0] < b[0] || p[0] > b[2] || p[1] < b[1] || p[1] > b[3]) continue;
      if (pip(p, v.wp.polygon)) return v.wp.id;
    }
    return null;
  }

  private bindInput(host: HTMLElement): void {
    const c = this.app.canvas;
    let drag: { x: number; y: number; wx: number; wy: number; moved: boolean } | null = null;
    c.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return; // PPM = menu kontekstowe
      drag = { x: e.clientX, y: e.clientY, wx: this.world.x, wy: this.world.y, moved: false };
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      const r = c.getBoundingClientRect();
      if (drag) {
        const dx = e.clientX - drag.x,
          dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
        if (drag.moved) {
          this.world.position.set(drag.wx + dx, drag.wy + dy);
          c.style.cursor = 'grabbing';
        }
        return;
      }
      if (this.buildMode) {
        const gh = this.ghostAt(this.screenToWorld(e.clientX - r.left, e.clientY - r.top));
        if (gh?.c !== this.ghost?.c || gh?.r !== this.ghost?.r) {
          this.ghost = gh;
          this.drawGhost();
        }
        c.style.cursor = 'crosshair';
        return;
      }
      const id = this.parcelAt(this.screenToWorld(e.clientX - r.left, e.clientY - r.top));
      if (id !== this.hovered) {
        this.hovered = id;
        c.style.cursor = id ? 'pointer' : 'default';
        this.drawSelection();
        this.onHover(id);
      }
    });
    c.addEventListener('pointerup', (e) => {
      const r = c.getBoundingClientRect();
      if (drag && !drag.moved) {
        const p = this.screenToWorld(e.clientX - r.left, e.clientY - r.top);
        const gh = this.buildMode ? this.ghostAt(p) : null;
        const bid = this.buildMode ? null : this.buildingAt(p);
        if (gh) this.onBuildClick(gh.c, gh.r);
        else if (bid) this.onBuildingClick(bid);
        else this.onParcelClick(this.parcelAt(p), e.shiftKey);
      }
      drag = null;
      c.style.cursor = 'default';
    });
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const r = c.getBoundingClientRect();
        this.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015));
      },
      { passive: false },
    );
    c.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.buildMode) {
        this.onBuildCancel();
        return;
      }
      const r = c.getBoundingClientRect();
      this.onParcelContext(
        this.parcelAt(this.screenToWorld(e.clientX - r.left, e.clientY - r.top)),
        e.clientX,
        e.clientY,
      );
    });
    void host;
  }

  setLayer(l: MapLayer): void {
    this.layer = l;
    this.drawParcels(true);
  }
  getLayer(): MapLayer {
    return this.layer;
  }
  /** Ustawienia grafiki: pogoda cząsteczkowa i tekstury pól (prążki). */
  private textures = true;
  setGfx(p: { particles: boolean; textures: boolean; hiRes?: boolean }): void {
    this.weatherFx.enabled = p.particles;
    const res = p.hiRes === false ? 1 : Math.min(2, window.devicePixelRatio || 1);
    if (this.app.renderer.resolution !== res) {
      this.app.renderer.resolution = res;
      this.app.resize();
    }
    if (this.textures !== p.textures) {
      this.textures = p.textures;
      this.drawParcels(true);
    }
    this.dirty = true;
  }
  setMulti(ids: Iterable<string>): void {
    this.multi = new Set(ids);
    this.drawSelection();
  }
  select(id: string | null): void {
    this.selected = id;
    this.drawSelection();
    this.drawLabels();
  }
  zoomBy(f: number): void {
    this.zoomAt(this.app.screen.width / 2, this.app.screen.height / 2, f);
  }

  /** Stan gry zmienił się poza upływem czasu (komenda gracza na pauzie) – przejrzyj działki. */
  invalidate(): void {
    this.parcelsTick = -1;
    this.parcelsAt = 0;
    this.dirty = true;
  }

  /** Wywoływane co klatkę. alpha = ułamek bieżącego ticka (płynny ruch maszyn między tickami). */
  frame(alpha: number): void {
    const st = this.sim.state;
    const month = tickToDate(st.clock.tick).month;
    if (month !== this.lastMonth) this.drawStatic();
    // przegląd działek tylko po upływie czasu gry i najwyżej ~5 razy na sekundę
    const nowMs = performance.now();
    if (st.clock.tick !== this.parcelsTick && nowMs - this.parcelsAt > 200) {
      this.parcelsTick = st.clock.tick;
      this.parcelsAt = nowMs;
      this.drawParcels();
    }
    const yk = this.yardSignature();
    if (yk !== this.yardKey) {
      this.yardKey = yk;
      this.drawYard();
    }
    const camera = `${this.world.position.x}|${this.world.position.y}|${this.world.scale.x}`;
    if (this.labelsBox && camera !== this.lastCamera) {
      // przesunięcie mapy poza obszar podpisów – dorysuj podpisy dla nowego widoku
      const vp = this.viewport(),
        b = this.labelsBox;
      if (vp.x0 < b[0] || vp.y0 < b[1] || vp.x1 > b[2] || vp.y1 > b[3]) this.drawLabels();
    }
    const moving = st.jobs.some((j) => j.data.kind === 'field' && j.start <= st.clock.tick);
    const now = performance.now();
    const dtMs = now - this.lastFrameTime;
    this.lastFrameTime = now;
    if (this.weatherFx.active || st.weather.kind !== this.lastWeather) this.dirty = true;
    if (camera !== this.lastCamera || st.clock.tick !== this.lastRenderedTick || moving) this.dirty = true;
    if (!this.dirty) return;
    this.lastWeather = st.weather.kind;
    this.weatherFx.update(
      st.weather,
      this.app.screen.width,
      this.app.screen.height,
      dtMs,
      st.weather.dayIndex,
    );
    this.drawJobs(st.clock.tick + alpha);
    this.drawNight(st.clock.tick + alpha);
    const r = this.app.screen;
    this.vignette.width = r.width;
    this.vignette.height = r.height;
    Culler.shared.cull(this.parcelLayer, new Rectangle(0, 0, r.width, r.height));
    this.app.render();
    this.dirty = false;
    this.lastCamera = camera;
    this.lastRenderedTick = st.clock.tick;
  }

  private drawJobs(t: number): void {
    const og = this.overlay.clear();
    const seen = new Set<string>();
    for (const job of this.sim.state.jobs) {
      if (job.data.kind !== 'field' || job.start > t) continue; // zadanie czeka w kolejce
      seen.add(job.id);
      const pose = this.jobPose(job, job.data, t, og);
      let mv = this.machineViews.get(job.id);
      if (!mv) {
        mv = drawMachine(this.sim, job.data);
        this.machineViews.set(job.id, mv);
        this.machinesLayer.addChild(mv);
      }
      mv.position.set(pose.p[0], pose.p[1]);
      mv.rotation = pose.heading;
      const s = this.world.scale.x;
      mv.scale.set(Math.max(1, 16 / (6 * s)));
      // cień zawsze na SE – przeciwobrót wektora przesunięcia o kurs maszyny
      const shadow = mv.children[0];
      if (shadow?.label === 'shadow') {
        const c = Math.cos(-pose.heading),
          sn = Math.sin(-pose.heading);
        shadow.position.set(0.45 * c - 0.55 * sn, 0.45 * sn + 0.55 * c);
      }
    }
    for (const [id, mv] of this.machineViews)
      if (!seen.has(id)) {
        mv.destroy({ children: true });
        this.machineViews.delete(id);
      }
    for (const id of this.routeCache.keys()) if (!seen.has(id)) this.routeCache.delete(id);
  }

  /** Pozycja zestawu: dojazd drogami z siedliska → praca pasami wahadłowo → powrót tą samą trasą. */
  private jobPose(job: Job, d: FieldJobData, t: number, og: Graphics): { p: Pt; heading: number } {
    const wp = this.sim.world.parcel(d.parcelId);
    const path = farmToParcelPath(this.sim.world.world, wp);
    const [travel, work, ret] = job.phases as [Job['phases'][0], Job['phases'][0], Job['phases'][0]];
    const ang = (a: Pt, b: Pt) => Math.atan2(b[1] - a[1], b[0] - a[0]);
    if (t < travel.end) {
      const k = (t - travel.start) / Math.max(1, travel.end - travel.start);
      return pointAlong(path, k);
    }
    if (t >= ret.start) {
      const k = (t - ret.start) / Math.max(1, ret.end - ret.start);
      const back = pointAlong(path, 1 - Math.min(1, k));
      return { p: back.p, heading: back.heading + Math.PI };
    }
    const iDef = d.implementId
      ? this.sim.content.machine(this.sim.state.machines[d.implementId]!.defId)
      : null;
    const width = Math.max(0.7, iDef?.workWidthM ?? 2);
    let rc = this.routeCache.get(job.id);
    if (!rc) {
      const route = boustrophedon(this.stripes(wp, width));
      rc = { route, total: route.reduce((a, [p, q]) => a + Math.hypot(q[0] - p[0], q[1] - p[1]), 0) };
      this.routeCache.set(job.id, rc);
    }
    const route = rc.route;
    // awaria: zestaw stoi w miejscu przez czas przestoju (praca wydłużona o `delay`)
    const bd = d.breakdown;
    let wt = t,
      wEnd = work.end;
    if (bd) {
      wEnd -= bd.delay;
      if (t >= bd.at) wt = Math.max(bd.at, t - bd.delay);
    }
    const k = Math.max(0, Math.min(1, (wt - work.start) / Math.max(1, wEnd - work.start)));
    let left = k * rc.total;
    const after = OP_AFTER_COLOR[d.op];
    const lineW = width * 1.02;
    let pose = { p: route[0]?.[0] ?? wp.entry, heading: 0 };
    for (const [a, b] of route) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (left >= len) {
        og.moveTo(a[0], a[1]).lineTo(b[0], b[1]);
        left -= len;
        pose = { p: b, heading: ang(a, b) };
      } else {
        const p = lerp(a, b, left / Math.max(0.01, len));
        og.moveTo(a[0], a[1]).lineTo(p[0], p[1]);
        pose = { p, heading: ang(a, b) };
        break;
      }
    }
    og.stroke({ width: lineW, color: after.color, alpha: after.alpha, cap: 'butt' });
    return pose;
  }

  private drawNight(t: number): void {
    const d = tickToDate(Math.floor(t));
    const h = d.hour + d.minute / 60;
    // długość dnia w Polsce: ok. 7,7 h (21 XII) … 16,7 h (21 VI); przejście zmierzchu ok. 1,5 h
    const dayLen = 12.2 + 4.5 * Math.cos(((d.dayOfYear - 172) / 365) * 2 * Math.PI);
    const dist = Math.abs(h - 12.3) - dayLen / 2; // > 0 po zachodzie / przed wschodem
    const a = Math.max(0, Math.min(0.55, ((dist + 0.75) / 1.5) * 0.55));
    const r = this.app.screen;
    this.night.clear();
    if (a > 0.01)
      this.night.rect(0, 0, r.width, r.height).fill({ color: mix(0x0a1030, 0x301a40, 0.2), alpha: a });
  }

  destroy(): void {
    this.app.destroy(true, { children: true });
  }
}

/** Tekstura winiety (radialny gradient) – raz, w pamięci. */
function vignetteTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(128, 128, 70, 128, 128, 182);
  grd.addColorStop(0, 'rgba(6,10,14,0)');
  grd.addColorStop(1, 'rgba(6,10,14,0.55)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  return Texture.from(c);
}

function pip(p: Pt, r: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]!,
      [xj, yj] = r[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
