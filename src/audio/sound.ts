/**
 * Dźwięk gry: efekty generowane proceduralnie w Web Audio (bez plików).
 * Każdy efekt można podmienić na plik – wpisz adres w SOUND_FILES (np. 'sounds/coin.ogg' w public/).
 * Tła (deszcz, praca maszyn) to pętle o głośności sterowanej stanem gry.
 * Kontekst audio powstaje dopiero po pierwszej interakcji użytkownika (wymóg przeglądarek).
 */
export type Sfx = 'click' | 'coin' | 'spend' | 'engine' | 'done' | 'harvest' | 'error' | 'thunder' | 'step';

/** Podmiana efektów na pliki (opcjonalnie). */
export const SOUND_FILES: Partial<Record<Sfx, string>> = {};

const PREFS_KEY = 'polskaFarma:audio';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  volume = 0.6;
  muted = false;

  constructor() {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as { volume?: number; muted?: boolean };
      if (typeof p.volume === 'number') this.volume = p.volume;
      if (typeof p.muted === 'boolean') this.muted = p.muted;
    } catch {
      /* brak zapisanych ustawień */
    }
  }

  /** Wywołać w obsłudze kliknięcia – tworzy / wznawia kontekst audio. */
  unlock(): void {
    if (!this.ctx) {
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.applyVolume();
      this.startAmbience();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setVolume(v: number, muted = this.muted): void {
    this.volume = Math.max(0, Math.min(1, v));
    this.muted = muted;
    localStorage.setItem(PREFS_KEY, JSON.stringify({ volume: this.volume, muted: this.muted }));
    this.applyVolume();
  }

  private applyVolume(): void {
    if (this.master && this.ctx)
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
  }

  play(name: Sfx): void {
    const c = this.ctx,
      out = this.master;
    if (!c || !out || this.muted || this.volume === 0) return;
    const file = SOUND_FILES[name];
    if (file) {
      void this.playFile(file);
      return;
    }
    const t = c.currentTime;
    switch (name) {
      case 'click':
        this.tone(1100, 0.04, 'square', 0.08, t);
        break;
      case 'step':
        this.tone(700, 0.05, 'triangle', 0.08, t);
        break;
      case 'coin':
        this.tone(988, 0.08, 'square', 0.12, t);
        this.tone(1319, 0.22, 'square', 0.12, t + 0.07);
        break;
      case 'spend':
        this.tone(330, 0.09, 'triangle', 0.15, t);
        this.tone(247, 0.14, 'triangle', 0.12, t + 0.07);
        break;
      case 'done':
        this.tone(523, 0.12, 'sine', 0.18, t);
        this.tone(659, 0.12, 'sine', 0.18, t + 0.1);
        this.tone(784, 0.25, 'sine', 0.18, t + 0.2);
        break;
      case 'error':
        this.tone(160, 0.18, 'sawtooth', 0.12, t);
        break;
      case 'engine': {
        // rozruch diesla: piła z rosnącą częstotliwością i dudnieniem
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(28, t);
        o.frequency.exponentialRampToValueAtTime(62, t + 0.7);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.2, t + 0.15);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
        o.connect(this.lowpass(500)).connect(g).connect(out);
        o.start(t);
        o.stop(t + 1.2);
        break;
      }
      case 'harvest':
        this.noise(0.6, 1800, 0.15, t);
        break;
      case 'thunder':
        this.noise(2.2, 180, 0.5, t);
        break;
    }
  }

  /** Tła: deszcz (0–1) i liczba pracujących maszyn. */
  setAmbience(rain: number, machines: number): void {
    if (!this.ctx || !this.rainGain || !this.engineGain) return;
    const t = this.ctx.currentTime;
    this.rainGain.gain.setTargetAtTime(rain * 0.18, t, 0.8);
    this.engineGain.gain.setTargetAtTime(Math.min(1, machines) * 0.05, t, 0.5);
  }

  private startAmbience(): void {
    const c = this.ctx!;
    // deszcz: pętla szumu przez filtr pasmowy
    const src = c.createBufferSource();
    src.buffer = this.noiseBuffer(2);
    src.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2400;
    bp.Q.value = 0.6;
    this.rainGain = c.createGain();
    this.rainGain.gain.value = 0;
    src.connect(bp).connect(this.rainGain).connect(this.master!);
    src.start();
    // warkot silnika w oddali: dwie niskie piły z lekkim rozstrojeniem
    this.engineGain = c.createGain();
    this.engineGain.gain.value = 0;
    const lp = this.lowpass(220);
    lp.connect(this.engineGain).connect(this.master!);
    for (const f of [41, 43.5]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(lp);
      o.start();
    }
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, at: number): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(this.master!);
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  private noise(dur: number, cutoff: number, vol: number, at: number): void {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuffer(dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(this.lowpass(cutoff)).connect(g).connect(this.master!);
    src.start(at);
  }

  private lowpass(freq: number): BiquadFilterNode {
    const f = this.ctx!.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = freq;
    return f;
  }

  private noiseBuffer(sec: number): AudioBuffer {
    const key = `noise${sec}`;
    let b = this.buffers.get(key);
    if (!b) {
      const c = this.ctx!;
      b = c.createBuffer(1, Math.floor(c.sampleRate * sec), c.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.buffers.set(key, b);
    }
    return b;
  }

  private async playFile(url: string): Promise<void> {
    const c = this.ctx!;
    let b = this.buffers.get(url);
    if (!b) {
      const res = await fetch(url);
      b = await c.decodeAudioData(await res.arrayBuffer());
      this.buffers.set(url, b);
    }
    const src = c.createBufferSource();
    src.buffer = b;
    src.connect(this.master!);
    src.start();
  }
}

export const sound = new SoundEngine();
