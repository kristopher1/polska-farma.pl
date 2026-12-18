import { useEffect, useRef } from 'preact/hooks';
import { env, ui } from '../app/store';

const W = 220;

/** Minimapa: cały obręb, Twoje działki, prostokąt widoku; kliknięcie przenosi kamerę. */
export function Minimap() {
  const ref = useRef<HTMLCanvasElement>(null);
  const world = env.world!;
  const b = world.bounds;
  const k = W / (b.maxX - b.minX);
  const H = Math.round((b.maxY - b.minY) * k);
  useEffect(() => {
    let raf = 0,
      last = 0;
    // podkład (lasy, woda, działki) rysowany do osobnego canvasu tylko po zmianie kolorów działek;
    // co klatkę minimapy kopiujemy gotowy obraz i dorysowujemy prostokąt widoku
    const base = document.createElement('canvas');
    base.width = W;
    base.height = H;
    let baseKey = '';
    let viewKey = '';
    const tx = (x: number) => (x - b.minX) * k,
      ty = (y: number) => (y - b.minY) * k;
    const colorOf = (i: number): string | null => {
      const p = world.parcels[i]!;
      const st = env.game!.sim.state.parcels[p.id];
      if (st?.owner === 'player') return '#f2c94c';
      if (st?.forSale) return '#56a0e0';
      if (p.landUse === 'arable') return st?.crop ? '#5d8a3a' : '#7a6440';
      if (p.landUse === 'meadow') return '#5e8a45';
      return null;
    };
    const drawBase = (colors: (string | null)[]) => {
      const c = base.getContext('2d')!;
      c.fillStyle = '#1e241a';
      c.fillRect(0, 0, W, H);
      const poly = (pts: [number, number][]) => {
        c.beginPath();
        pts.forEach((p, i) => (i ? c.lineTo(tx(p[0]), ty(p[1])) : c.moveTo(tx(p[0]), ty(p[1]))));
        c.closePath();
      };
      for (const a of world.areas) {
        if (a.kind === 'forest' || a.kind === 'water') {
          poly(a.polygon);
          c.fillStyle = a.kind === 'forest' ? '#2c5a2b' : '#3f74a8';
          c.fill();
        }
      }
      world.parcels.forEach((p, i) => {
        const col = colors[i];
        if (!col) return;
        c.fillStyle = col;
        poly(p.polygon);
        c.fill();
      });
    };
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      if (t - last < 250) return;
      last = t;
      const cv = ref.current,
        g = env.game;
      if (!cv || !g) return;
      const colors = world.parcels.map((_, i) => colorOf(i));
      const key = colors.join('');
      const v = g.renderer?.viewport();
      const vk = v ? `${v.x0}|${v.y0}|${v.x1}|${v.y1}` : '';
      if (key === baseKey && vk === viewKey) return;
      if (key !== baseKey) {
        baseKey = key;
        drawBase(colors);
      }
      viewKey = vk;
      const c = cv.getContext('2d')!;
      c.drawImage(base, 0, 0);
      if (v) {
        c.strokeStyle = '#fff';
        c.lineWidth = 1.5;
        c.strokeRect(tx(v.x0), ty(v.y0), (v.x1 - v.x0) * k, (v.y1 - v.y0) * k);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  const click = (e: MouseEvent) => {
    const r = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
    env.game?.renderer?.focus([b.minX + (e.clientX - r.left) / k, b.minY + (e.clientY - r.top) / k]);
  };
  void ui;
  return (
    <canvas
      ref={ref}
      class="minimap card"
      width={W}
      height={H}
      onClick={click}
      title="Minimapa – kliknij, aby przejść"
    />
  );
}
