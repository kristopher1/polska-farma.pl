/**
 * Deterministyczny generator liczb losowych (sfc32). Stan trzymany w GameState,
 * więc ta sama gra z tym samym ziarnem daje identyczny przebieg – także po wczytaniu zapisu.
 */
export type RngState = [number, number, number, number];

export function seedRng(seed: number): RngState {
  // rozproszenie ziarna (splitmix32)
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x9e3779b9) >>> 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return (z ^ (z >>> 16)) >>> 0;
  };
  const st: RngState = [next(), next(), next(), next()];
  for (let i = 0; i < 12; i++) rngNext(st);
  return st;
}

/** Liczba z [0, 1). Mutuje stan. */
export function rngNext(st: RngState): number {
  let [a, b, c, d] = st;
  a >>>= 0;
  b >>>= 0;
  c >>>= 0;
  d >>>= 0;
  const t = (((a + b) >>> 0) + d) >>> 0;
  d = (d + 1) >>> 0;
  a = b ^ (b >>> 9);
  b = (c + (c << 3)) >>> 0;
  c = (c << 21) | (c >>> 11);
  c = (c + t) >>> 0;
  st[0] = a >>> 0;
  st[1] = b;
  st[2] = c;
  st[3] = d;
  return t / 4294967296;
}

export function rngRange(st: RngState, min: number, max: number): number {
  return min + rngNext(st) * (max - min);
}

/** Rozkład normalny (Box–Muller). */
export function rngNormal(st: RngState, mean = 0, sd = 1): number {
  const u = Math.max(1e-12, rngNext(st));
  const v = rngNext(st);
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Stabilny hash tekstu → liczba (np. do cech działki zależnych tylko od jej id). */
export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
