import { Container, Graphics } from 'pixi.js';
import type { Simulation } from '../core';
import type { Operation } from '../core/content/schema';
import type { FieldJobData } from '../core/state';
import { hex, PAL } from './colors';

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

/**
 * Zestaw rysowany wektorowo w metrach (oś X = kierunek jazdy).
 * Ciągnik: maska w kolorze marki, czarne koła; za nim maszyna o szerokości roboczej.
 */
export function drawMachine(sim: Simulation, d: FieldJobData): Container {
  const c = new Container();
  const g = new Graphics();
  const impl = d.implementId ? sim.content.machine(sim.state.machines[d.implementId]!.defId) : null;
  const tr = d.tractorId ? sim.content.machine(sim.state.machines[d.tractorId]!.defId) : null;
  if (impl?.selfPropelled) {
    // kombajn: korpus, kabina, heder z przodu
    const w = impl.workWidthM ?? 3.6;
    g.roundRect(-4.5, -1.5, 7, 3, 0.4).fill(hex(impl.color)).stroke({ width: 0.15, color: 0x000000 });
    g.rect(1.2, -0.9, 1.4, 1.8).fill(0x2c3e50);
    g.rect(2.6, -w / 2, 0.9, w)
      .fill(0x8a7a2a)
      .stroke({ width: 0.1, color: 0x000000 });
    g.rect(-5.2, -0.2, 1.2, 0.4).fill(0x555555); // rura wyładowcza
  } else {
    const cat = impl?.category;
    const implColor = impl ? hex(impl.color) : 0x777777;
    g.rect(-3.6, -0.15, 1.2, 0.3).fill(0x333333);
    if (cat === 'baler') {
      // prasa: wąska skrzynia z zespołem podbierającym z boku (jedzie po wale)
      g.roundRect(-6.2, -0.9, 2.6, 1.8, impl?.baleKind === 'round' ? 0.8 : 0.2)
        .fill(implColor)
        .stroke({ width: 0.1, color: 0x000000 });
      g.rect(-4.4, 0.9, 0.8, 1.2).fill(0x555555);
    } else if (cat === 'wrapper') {
      g.circle(-4.6, 0, 1.0).fill(0xf4f4ee).stroke({ width: 0.15, color: implColor });
    } else if (cat === 'loader') {
      // TUR: ramiona i chwytak z przodu ciągnika
      g.rect(1.6, -0.75, 1.6, 0.15).fill(implColor);
      g.rect(1.6, 0.6, 1.6, 0.15).fill(implColor);
      g.rect(3.1, -0.9, 0.35, 1.8).fill(0x333333);
    } else {
      const iw = Math.max(1.2, impl?.workWidthM ?? 1.5);
      g.rect(-4.6, -iw / 2, 1.1, iw)
        .fill(implColor)
        .stroke({ width: 0.1, color: 0x000000 });
    }
    // koła
    g.roundRect(-1.6, -1.05, 1.3, 0.45, 0.15).fill(0x111111);
    g.roundRect(-1.6, 0.6, 1.3, 0.45, 0.15).fill(0x111111);
    g.roundRect(0.6, -0.85, 0.8, 0.3, 0.1).fill(0x111111);
    g.roundRect(0.6, 0.55, 0.8, 0.3, 0.1).fill(0x111111);
    // korpus i kabina
    g.roundRect(-1.4, -0.6, 3.1, 1.2, 0.3)
      .fill(tr ? hex(tr.color) : 0xc0392b)
      .stroke({ width: 0.1, color: 0x000000 });
    g.rect(-1.3, -0.5, 1.0, 1.0).fill(0x34495e);
    g.circle(1.2, -0.35, 0.12).fill(0x222222); // rura wydechowa
  }
  c.addChild(g);
  return c;
}
