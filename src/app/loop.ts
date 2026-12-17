import type { Simulation } from '../core';
import { REAL_MS_PER_TICK_X1 } from '../core/time';

/**
 * Pętla gry: zamienia czas rzeczywisty na ticki symulacji wg prędkości (pauza, ×1 … ×100)
 * i woła renderer z ułamkiem ticka do płynnej interpolacji ruchu.
 */
export class GameLoop {
  private acc = 0;
  private last = 0;
  private raf = 0;
  private running = false;
  /** Maks. ticków na klatkę – chroni przed „spiralą śmierci” po uśpieniu karty. */
  private readonly maxTicksPerFrame = 60;

  constructor(
    private readonly sim: Simulation,
    private readonly onFrame: (alpha: number, ticked: boolean) => void,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const step = (now: number) => {
      if (!this.running) return;
      const dt = Math.min(250, now - this.last);
      this.last = now;
      const speed = this.sim.state.clock.speed;
      let ticked = false;
      if (speed > 0) {
        this.acc += dt * speed;
        let n = Math.floor(this.acc / REAL_MS_PER_TICK_X1);
        if (n > 0) {
          if (n > this.maxTicksPerFrame) {
            n = this.maxTicksPerFrame;
            this.acc = 0;
          } else this.acc -= n * REAL_MS_PER_TICK_X1;
          this.sim.advance(n);
          ticked = true;
        }
      }
      this.onFrame(speed > 0 ? this.acc / REAL_MS_PER_TICK_X1 : 0, ticked);
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }
}
