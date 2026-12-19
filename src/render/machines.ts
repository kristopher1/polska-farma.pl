import { Container, Graphics } from 'pixi.js';
import type { Simulation } from '../core';
import type { Operation } from '../core/content/schema';
import type { FieldJobData } from '../core/state';
import { hex, mix, PAL } from './colors';

/** Kolor pasa „za maszyną” – tekstura pola zmienia się na bieżąco. */
export const OP_AFTER_COLOR: Record<Operation, { color: number; alpha: number }> = {
  plough: { color: PAL.ploughed, alpha: 1 },
  cultivate: { color: PAL.cultivated, alpha: 1 },
  sow: { color: 0x7a6a3c, alpha: 0.95 },
  fertilize: { color: 0xf0f0e0, alpha: 0.22 },
  spray: { color: 0x7fb8e6, alpha: 0.25 },
  harvest: { color: PAL.stubble, alpha: 1 },
  transport: { color: 0x000000, alpha: 0 },
  mow: { color: 0xb7c46a, alpha: 0.9 },
  ted: { color: 0xc9c27a, alpha: 0.8 },
  rake: { color: 0x9fb35a, alpha: 0.85 },
  bale: { color: 0x9fb35a, alpha: 0.6 },
  wrap: { color: 0x000000, alpha: 0 },
  collect: { color: 0x000000, alpha: 0 },
  manure: { color: 0x5a4632, alpha: 0.55 },
  lime: { color: 0xe8e4d8, alpha: 0.5 },
};

const dk = (c: number, k: number) => mix(c, 0x000000, k);
const lt = (c: number, k: number) => mix(c, 0xffffff, k);
const TIRE = 0x1a1b1d;
const STEEL = 0xb9c0c8;

/** Opona w rzucie: guma z bieżnikiem (poprzeczne prążki). */
function tire(g: Graphics, x: number, y: number, len: number, w: number): void {
  g.roundRect(x, y, len, w, Math.min(w, len) * 0.35).fill(TIRE);
  const n = Math.max(3, Math.round(len / 0.16));
  for (let i = 1; i < n; i++)
    g.moveTo(x + (len * i) / n, y + w * 0.12).lineTo(x + (len * i) / n, y + w * 0.88);
  g.stroke({ width: 0.05, color: 0x3a3c40 });
}

/** Ciągnik (oś X = kierunek jazdy, przód w +X); 0 w okolicy tylnej osi. */
function tractor(g: Graphics, sh: Graphics, color: number, cab: boolean, big: boolean): void {
  const k = big ? 1.12 : 1;
  sh.roundRect(-1.7 * k, -1.2 * k, 1.5 * k, 2.4 * k, 0.4);
  sh.roundRect(-0.3 * k, -0.9 * k, 2.3 * k, 1.8 * k, 0.4);
  // koła: tylne duże, przednie mniejsze
  tire(g, -1.7 * k, -1.22 * k, 1.45 * k, 0.56 * k);
  tire(g, -1.7 * k, 0.66 * k, 1.45 * k, 0.56 * k);
  tire(g, 0.75 * k, -0.92 * k, 0.85 * k, 0.32 * k);
  tire(g, 0.75 * k, 0.6 * k, 0.85 * k, 0.32 * k);
  // zaczep
  g.rect(-2.1 * k, -0.08, 0.5, 0.16).fill(0x2a2a2a);
  // maska: kolor marki, jasny grzbiet, ciemny grill z przodu
  g.roundRect(-0.25 * k, -0.42 * k, 2.25 * k, 0.84 * k, 0.32 * k)
    .fill(color)
    .stroke({ width: 0.06, color: dk(color, 0.5) });
  g.roundRect(0.0, -0.14 * k, 1.85 * k, 0.28 * k, 0.12).fill({ color: lt(color, 0.35), alpha: 0.8 });
  g.roundRect(1.82 * k, -0.34 * k, 0.16 * k, 0.68 * k, 0.06).fill(0x23262a);
  // błotniki: zakrywają tylko wewnętrzną część kół – bieżnik widać z góry
  for (const sy of [-1, 1]) {
    const y0 = sy < 0 ? -0.98 * k : 0.62 * k;
    g.roundRect(-1.62 * k, y0, 1.3 * k, 0.36 * k, 0.16)
      .fill(dk(color, 0.12))
      .stroke({ width: 0.05, color: dk(color, 0.5) });
    g.roundRect(-1.5 * k, y0 + 0.07 * k, 1.06 * k, 0.1 * k, 0.05).fill({
      color: lt(color, 0.3),
      alpha: 0.7,
    });
  }
  if (cab) {
    // kabina: przeszklenie (ciemne, z odbiciem nieba) i dach
    g.roundRect(-1.55 * k, -0.68 * k, 1.45 * k, 1.36 * k, 0.22)
      .fill(0x1d2b3a)
      .stroke({ width: 0.06, color: 0x0d141c });
    g.roundRect(-1.45 * k, -0.58 * k, 1.25 * k, 1.16 * k, 0.18).fill(mix(0xe9ecef, color, 0.06));
    g.roundRect(-1.38 * k, -0.5 * k, 0.5 * k, 1.0 * k, 0.12).fill({ color: 0xffffff, alpha: 0.35 });
    g.roundRect(-0.26 * k, -0.6 * k, 0.12 * k, 1.2 * k, 0.05).fill({ color: 0x9ec6e8, alpha: 0.6 }); // przednia szyba
  } else {
    // bez kabiny: fotel i pałąk
    g.roundRect(-1.2 * k, -0.28, 0.55, 0.56, 0.14).fill(0x2a2a2a);
    g.rect(-1.45 * k, -0.62 * k, 0.1, 1.24 * k).fill(0x3a3a3a);
  }
  g.circle(0.15 * k, -0.3 * k, 0.09)
    .fill(0x2a2a2a)
    .stroke({ width: 0.03, color: 0x777777 }); // wydech
}

/**
 * Zestaw rysowany wektorowo w metrach (oś X = kierunek jazdy). Pierwsze dziecko kontenera
 * to cień (`label = 'shadow'`) – renderer przesuwa go na SE niezależnie od obrotu.
 */
export function drawMachine(sim: Simulation, d: FieldJobData): Container {
  const c = new Container();
  const sh = new Graphics();
  sh.label = 'shadow';
  const g = new Graphics();
  const impl = d.implementId ? sim.content.machine(sim.state.machines[d.implementId]!.defId) : null;
  const tr = d.tractorId ? sim.content.machine(sim.state.machines[d.tractorId]!.defId) : null;
  if (impl?.selfPropelled) {
    // ładowarki samojezdne (teleskopowe) rysujemy jak wąską maszynę samojezdną
    combine(g, sh, hex(impl.color), impl.workWidthM ?? (impl.category === 'combine' ? 3.6 : 2));
  } else {
    const cat = impl?.category;
    const ic = impl ? hex(impl.color) : 0x777777;
    const w = Math.max(1.2, impl?.workWidthM ?? 1.5);
    const X = -2.0; // zaczep
    if (cat === 'plough') {
      // rama skośna i odkładnice (lśniąca stal)
      const n = Math.max(2, Math.round(w / 0.35));
      const len = n * 0.85;
      sh.poly([X, -0.3, X - len, w / 2 + 0.3, X - len - 0.4, w / 2 - 0.2, X - 0.3, -0.5]);
      g.moveTo(X, 0)
        .lineTo(X - len, w / 2)
        .stroke({ width: 0.22, color: ic });
      for (let i = 0; i < n; i++) {
        const t = (i + 0.6) / n;
        const bx = X - len * t,
          by = (w / 2) * t - 0.1;
        g.poly([bx, by - 0.25, bx - 0.6, by + 0.05, bx - 0.55, by + 0.3, bx + 0.08, by - 0.02])
          .fill(STEEL)
          .stroke({ width: 0.04, color: 0x55606a });
      }
      g.circle(X - len, w / 2 + 0.15, 0.25).fill(TIRE);
    } else if (cat === 'cultivator') {
      sh.rect(X - 2.2, -w / 2, 2.2, w);
      g.rect(X - 0.4, -0.1, 0.4, 0.2).fill(dk(ic, 0.3));
      g.roundRect(X - 1.4, -w / 2, 1.0, w, 0.12)
        .fill(ic)
        .stroke({ width: 0.05, color: dk(ic, 0.5) });
      for (let y = -w / 2 + 0.18; y < w / 2; y += 0.28)
        for (const x of [X - 0.65, X - 1.15]) g.circle(x, y + (x < X - 1 ? 0.14 : 0), 0.06).fill(0x2a2a2a);
      // wał doprawiający
      g.roundRect(X - 2.1, -w / 2, 0.5, w, 0.2).fill(dk(STEEL, 0.25));
      for (let y = -w / 2 + 0.12; y < w / 2; y += 0.2) g.moveTo(X - 2.1, y).lineTo(X - 1.6, y);
      g.stroke({ width: 0.03, color: 0x4a4f55 });
    } else if (cat === 'seeder') {
      sh.rect(X - 2.0, -w / 2, 2.0, w);
      g.roundRect(X - 1.6, -w / 2, 1.2, w, 0.15)
        .fill(ic)
        .stroke({ width: 0.05, color: dk(ic, 0.5) });
      g.roundRect(X - 1.5, -w / 2 + 0.1, 1.0, w - 0.2, 0.1).fill(lt(ic, 0.25)); // pokrywa skrzyni
      g.rect(X - 1.5, -w / 2 + 0.1, 0.2, w - 0.2).fill({ color: 0xffffff, alpha: 0.25 });
      for (let y = -w / 2 + 0.1; y < w / 2; y += 0.125) g.moveTo(X - 1.65, y).lineTo(X - 2.0, y);
      g.stroke({ width: 0.03, color: 0x333333 });
      g.rect(X - 0.4, -0.1, 0.4, 0.2).fill(dk(ic, 0.3));
    } else if (cat === 'sprayer') {
      // zbiornik i rozłożona belka z dyszami
      sh.roundRect(X - 2.0, -0.7, 1.8, 1.4, 0.5);
      g.moveTo(X - 1.9, -w / 2)
        .lineTo(X - 1.9, w / 2)
        .stroke({ width: 0.12, color: 0x3a3f45 });
      for (let y = -w / 2; y <= w / 2; y += 0.5) g.circle(X - 1.9, y, 0.05).fill(ic);
      g.roundRect(X - 1.7, -0.65, 1.5, 1.3, 0.55)
        .fill(0xf2f2ee)
        .stroke({ width: 0.05, color: 0x9a9a94 });
      g.roundRect(X - 1.55, -0.5, 0.5, 1.0, 0.25).fill({ color: 0xffffff, alpha: 0.7 });
      g.roundRect(X - 1.8, -0.7, 0.2, 1.4, 0.05).fill(ic);
    } else if (cat === 'spreader' && w <= 8) {
      // rozrzutnik obornika: przyczepa z ładunkiem i wałkami z tyłu
      trailerBox(g, sh, X, 4.2, 2.0, ic, 0x5a4330);
      g.rect(X - 5.0, -1.0, 0.45, 2.0).fill(dk(STEEL, 0.35));
      for (let y = -0.9; y < 1; y += 0.3) g.circle(X - 4.78, y, 0.1).fill(0x2a2a2a);
    } else if (cat === 'spreader') {
      // rozsiewacz: lej z nawozem i dwie tarcze
      sh.rect(X - 1.8, -0.8, 1.6, 1.6);
      g.poly([X - 0.25, -0.8, X - 1.55, -0.8, X - 1.35, 0.8, X - 0.25, 0.8].map((v, i) => (i % 2 ? v : v)))
        .fill(ic)
        .stroke({ width: 0.05, color: dk(ic, 0.5) });
      g.rect(X - 1.35, -0.62, 0.95, 1.24).fill(0xe9e6d8);
      for (const y of [-0.35, 0.35]) {
        g.circle(X - 1.75, y, 0.28)
          .fill(dk(STEEL, 0.15))
          .stroke({ width: 0.04, color: 0x444444 });
        g.moveTo(X - 1.75, y - 0.22)
          .lineTo(X - 1.75, y + 0.22)
          .stroke({ width: 0.04, color: 0x444444 });
      }
    } else if (cat === 'trailer') {
      trailerBox(g, sh, X, 4.4, 2.1, ic, dk(ic, 0.35));
    } else if (cat === 'mower') {
      // listwa z dyskami tnącymi
      sh.rect(X - 1.2, -w / 2, 1.0, w);
      g.rect(X - 0.4, -0.1, 0.4, 0.2).fill(0x333333);
      g.roundRect(X - 1.1, -w / 2, 0.85, w, 0.2)
        .fill(ic)
        .stroke({ width: 0.05, color: dk(ic, 0.5) });
      for (let y = -w / 2 + 0.25; y < w / 2; y += 0.42) g.circle(X - 0.68, y, 0.17).fill(dk(STEEL, 0.1));
    } else if (cat === 'tedder' || cat === 'rake') {
      // wirniki z palcami
      const n = cat === 'rake' ? 1 : 4;
      const r = cat === 'rake' ? Math.min(1.7, w / 2) : w / n / 2;
      g.rect(X - 0.6 - r, -0.08, 0.6 + r, 0.16).fill(ic);
      if (n > 1) g.rect(X - 0.7 - r, -w / 2 + r * 0.6, 0.18, w - r * 1.2).fill(ic);
      for (let i = 0; i < n; i++) {
        const cy = n === 1 ? 0 : -w / 2 + r + i * 2 * r;
        const cx = X - 0.7 - r;
        sh.circle(cx, cy, r * 0.95);
        g.circle(cx, cy, r * 0.95).fill({ color: 0x000000, alpha: 0.12 });
        for (let a = 0; a < 8; a++) {
          const t = (a / 8) * Math.PI * 2;
          g.moveTo(cx, cy).lineTo(cx + Math.cos(t) * r * 0.95, cy + Math.sin(t) * r * 0.95);
        }
        g.stroke({ width: 0.05, color: 0x3a3a3a });
        g.circle(cx, cy, r * 0.25)
          .fill(ic)
          .stroke({ width: 0.04, color: dk(ic, 0.5) });
      }
    } else if (cat === 'baler') {
      const round = impl?.baleKind === 'round';
      sh.roundRect(X - 3.0, -1.0, 2.8, 2.0, 0.4);
      g.rect(X - 0.6, -0.1, 0.6, 0.2).fill(0x333333);
      g.rect(X - 1.5, 0.6, 1.0, 1.3).fill(0x4a4a4a); // podbieracz z boku
      for (let x = X - 1.45; x < X - 0.5; x += 0.15) g.moveTo(x, 0.65).lineTo(x, 1.85);
      g.stroke({ width: 0.03, color: 0x888888 });
      g.roundRect(X - 3.0, -0.95, 2.6, 1.9, round ? 0.85 : 0.2)
        .fill(ic)
        .stroke({ width: 0.05, color: dk(ic, 0.5) });
      g.roundRect(X - 2.8, -0.75, 2.2, 0.35, 0.12).fill({ color: lt(ic, 0.35), alpha: 0.7 });
      tire(g, X - 2.0, -1.2, 0.8, 0.25);
      tire(g, X - 2.0, 0.95, 0.8, 0.25);
    } else if (cat === 'wrapper') {
      sh.circle(X - 1.6, 0, 1.2);
      g.rect(X - 0.6, -0.1, 0.6, 0.2).fill(ic);
      g.circle(X - 1.6, 0, 1.15).fill(dk(ic, 0.2));
      g.circle(X - 1.6, 0, 0.85)
        .fill(0xf6f6f0)
        .stroke({ width: 0.05, color: 0xbdbdb5 });
      g.circle(X - 1.75, -0.15, 0.35).fill({ color: 0xffffff, alpha: 0.8 });
    } else if (cat === 'loader') {
      // TUR: ramiona po bokach maski i chwytak z przodu
      for (const y of [-0.62, 0.48]) g.roundRect(0.0, y, 2.9, 0.14, 0.05).fill(ic);
      g.roundRect(2.85, -0.95, 0.45, 1.9, 0.1).fill(dk(STEEL, 0.4)).stroke({ width: 0.05, color: 0x222222 });
      for (let y = -0.8; y < 0.9; y += 0.25) g.moveTo(3.3, y).lineTo(3.6, y);
      g.stroke({ width: 0.06, color: 0x555555 });
    }
    tractor(
      g,
      sh,
      tr ? hex(tr.color) : 0xc0392b,
      !tr || !['ursus-c330', 'vladimirec-t25'].includes(tr.id),
      (tr?.powerHp ?? 60) > 100,
    );
  }
  sh.fill({ color: 0x0a1206, alpha: 0.28 });
  c.addChild(sh, g);
  return c;
}

/** Przyczepa / skrzynia ładunkowa za zaczepem. */
function trailerBox(
  g: Graphics,
  sh: Graphics,
  X: number,
  len: number,
  w: number,
  color: number,
  load: number,
): void {
  sh.roundRect(X - 0.6 - len, -w / 2, len, w, 0.15);
  g.moveTo(X, 0)
    .lineTo(X - 0.8, 0)
    .stroke({ width: 0.14, color: 0x2a2a2a });
  tire(g, X - 0.6 - len * 0.62, -w / 2 - 0.12, 1.0, 0.3);
  tire(g, X - 0.6 - len * 0.62, w / 2 - 0.18, 1.0, 0.3);
  g.roundRect(X - 0.6 - len, -w / 2, len, w, 0.12)
    .fill(color)
    .stroke({ width: 0.06, color: dk(color, 0.5) });
  g.rect(X - 0.6 - len + 0.12, -w / 2 + 0.12, len - 0.24, w - 0.24).fill(load);
  for (let x = X - 0.6 - len + 0.8; x < X - 0.6; x += 0.8) g.moveTo(x, -w / 2 + 0.12).lineTo(x, w / 2 - 0.12);
  g.stroke({ width: 0.04, color: dk(load, 0.3), alpha: 0.6 });
}

/** Kombajn: korpus, kabina z przodu, zbiornik ziarna, heder z nagarniaczem, rura wyładowcza. */
function combine(g: Graphics, sh: Graphics, color: number, w: number): void {
  sh.roundRect(-4.8, -1.6, 8.6, 3.2, 0.5);
  sh.rect(2.6, -w / 2, 1.2, w);
  tire(g, 0.6, -1.65, 1.6, 0.55);
  tire(g, 0.6, 1.1, 1.6, 0.55);
  tire(g, -4.2, -1.35, 1.0, 0.4);
  tire(g, -4.2, 0.95, 1.0, 0.4);
  // heder i nagarniacz
  g.roundRect(2.5, -w / 2, 1.3, w, 0.15)
    .fill(dk(color, 0.15))
    .stroke({ width: 0.06, color: dk(color, 0.6) });
  g.rect(3.55, -w / 2 + 0.05, 0.2, w - 0.1).fill(STEEL);
  for (let y = -w / 2 + 0.25; y < w / 2; y += 0.5) g.moveTo(2.75, y).lineTo(3.45, y);
  g.stroke({ width: 0.06, color: lt(color, 0.4) });
  g.moveTo(2.95, -w / 2 + 0.1)
    .lineTo(2.95, w / 2 - 0.1)
    .stroke({ width: 0.12, color: 0x444444 });
  // korpus
  g.roundRect(-4.6, -1.25, 7.2, 2.5, 0.4)
    .fill(color)
    .stroke({ width: 0.07, color: dk(color, 0.55) });
  // zbiornik ziarna z ziarnem
  g.roundRect(-2.4, -1.05, 2.8, 2.1, 0.2).fill(dk(color, 0.3));
  g.roundRect(-2.25, -0.9, 2.5, 1.8, 0.15).fill(0xd9b45a);
  g.ellipse(-1.0, 0, 0.9, 0.6).fill({ color: 0xf0d27a, alpha: 0.8 });
  // komora silnika z kratką
  g.roundRect(-4.4, -0.9, 1.6, 1.8, 0.15).fill(dk(color, 0.2));
  for (let x = -4.3; x < -2.9; x += 0.18) g.moveTo(x, -0.75).lineTo(x, 0.75);
  g.stroke({ width: 0.04, color: dk(color, 0.5) });
  // kabina
  g.roundRect(0.75, -0.75, 1.55, 1.5, 0.25).fill(0x1d2b3a).stroke({ width: 0.06, color: 0x0d141c });
  g.roundRect(0.85, -0.62, 1.15, 1.24, 0.2).fill(mix(0xe9ecef, color, 0.08));
  g.roundRect(2.1, -0.65, 0.14, 1.3, 0.05).fill({ color: 0x9ec6e8, alpha: 0.7 });
  // rura wyładowcza złożona wzdłuż boku
  g.roundRect(-4.4, -1.55, 4.6, 0.3, 0.15)
    .fill(dk(color, 0.25))
    .stroke({ width: 0.04, color: dk(color, 0.6) });
  g.rect(-1.0, 0.95, 1.6, 0.18).fill({ color: lt(color, 0.4), alpha: 0.7 });
}
