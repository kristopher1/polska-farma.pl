import { Graphics } from 'pixi.js';
import type { Weather } from '../core/state';

/**
 * Pogoda cząsteczkowa w układzie ekranu (nie zależy od kamery).
 * Deszcz: ukośne kreski (wiatr), śnieg: płatki z dryfem, mgła: półprzezroczyste pasma,
 * burza: deszcz + błyski. Liczba cząstek zależy od rozmiaru ekranu i ustawienia jakości.
 * Losowość jest tu czysto wizualna (Math.random) – nie wpływa na symulację.
 */
interface P {
  x: number;
  y: number;
  v: number;
  s: number;
}

export class WeatherFx {
  readonly g = new Graphics();
  private ps: P[] = [];
  private kind: Weather['kind'] | null = null;
  private flash = 0;
  private wind = 0.25;
  enabled = true;

  /** Czy efekt jest aktywny (wymaga przerysowywania w każdej klatce). */
  get active(): boolean {
    return (
      this.enabled &&
      (this.kind === 'rain' || this.kind === 'snow' || this.kind === 'storm' || this.kind === 'fog')
    );
  }

  update(w: Weather, width: number, height: number, dtMs: number, dayIndex: number): void {
    if (w.kind !== this.kind) {
      this.kind = w.kind;
      this.ps = [];
      this.wind = 0.15 + ((dayIndex * 7919) % 100) / 250; // stały wiatr na dobę
    }
    const g = this.g.clear();
    if (!this.active) return;
    const dt = Math.min(50, dtMs) / 16.7;
    const area = (width * height) / (1440 * 900);
    if (this.kind === 'fog') {
      const t = performance.now() / 9000;
      for (let i = 0; i < 4; i++) {
        const y = ((i + 0.5) / 4) * height + Math.sin(t + i) * 40;
        g.rect(0, y - 90, width, 180).fill({
          color: 0xd8dde0,
          alpha: 0.07 + 0.03 * Math.sin(t * 1.7 + i * 2),
        });
      }
      return;
    }
    const snow = this.kind === 'snow';
    // zachmurzone niebo przy opadach
    g.rect(0, 0, width, height).fill({
      color: 0x1a2230,
      alpha: this.kind === 'storm' ? 0.22 : snow ? 0.06 : 0.12,
    });
    const target = Math.round((snow ? 260 : this.kind === 'storm' ? 520 : 360) * area);
    while (this.ps.length < target)
      this.ps.push({
        x: Math.random() * width,
        y: Math.random() * height,
        v: 0.6 + Math.random() * 0.8,
        s: Math.random(),
      });
    if (this.ps.length > target) this.ps.length = target;
    const fall = snow ? 1.2 : this.kind === 'storm' ? 15 : 11;
    const drift = this.wind * (this.kind === 'storm' ? 2 : 1) * fall;
    for (const p of this.ps) {
      p.y += fall * p.v * dt;
      p.x += (drift + (snow ? Math.sin((p.y + p.s * 300) / 40) * 0.6 : 0)) * dt;
      if (p.y > height + 10) {
        p.y = -10;
        p.x = Math.random() * (width + 200) - 100;
      }
      if (p.x > width + 20) p.x -= width + 40;
      if (snow) g.circle(p.x, p.y, 1 + p.s * 1.6);
      else g.moveTo(p.x, p.y).lineTo(p.x - drift * 0.9, p.y - fall * p.v * 0.9);
    }
    if (snow) g.fill({ color: 0xffffff, alpha: 0.85 });
    else g.stroke({ width: 1.2, color: 0xc8dcef, alpha: 0.55 });
    if (this.kind === 'storm') {
      if (this.flash <= 0 && Math.random() < 0.004 * dt) this.flash = 1;
      if (this.flash > 0) {
        g.rect(0, 0, width, height).fill({ color: 0xf4f6ff, alpha: 0.35 * this.flash });
        this.flash -= 0.08 * dt;
      }
    }
  }
}
