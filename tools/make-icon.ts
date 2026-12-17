/**
 * Generator ikony aplikacji „Polska Farma” (bez zewnętrznych bibliotek i plików graficznych).
 * Rysuje wektorowo (z nadpróbkowaniem 4×4): złote tło z zaokrąglonymi rogami, pasy pól
 * jak w Dworzyskach, czerwony ciągnik w stylu klasyka. Zapisuje build/icon.png (512 px)
 * oraz build/icon.ico (16–256 px, obrazy PNG wewnątrz ICO).
 *
 * Uruchomienie: npm run icon
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';

type RGBA = [number, number, number, number];
type Shape = { inside: (x: number, y: number) => boolean; color: RGBA };

const hex = (h: string, a = 255): RGBA => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
  a,
];

// układ współrzędnych 0..1
const roundRect = (x0: number, y0: number, x1: number, y1: number, r: number) => (x: number, y: number) => {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r),
    cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
const circle = (cx: number, cy: number, r: number) => (x: number, y: number) =>
  (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
const poly = (pts: [number, number][]) => (x: number, y: number) => {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!,
      [xj, yj] = pts[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const and =
  (a: (x: number, y: number) => boolean, b: (x: number, y: number) => boolean) => (x: number, y: number) =>
    a(x, y) && b(x, y);

const frame = roundRect(0.03, 0.03, 0.97, 0.97, 0.18);
// pasy pól: ukośne (jak wąskie działki), w dolnej części ikony
const strip = (k: number, col: string): Shape => ({
  inside: and(frame, (x, y) => {
    const v = y - 0.12 * x; // lekki skos
    return v > 0.56 + k * 0.085 && v <= 0.56 + (k + 1) * 0.085;
  }),
  color: hex(col),
});

const shapes: Shape[] = [
  { inside: frame, color: hex('#e5bd58') }, // złote niebo / tło
  { inside: and(frame, circle(0.78, 0.22, 0.1)), color: hex('#fff1c2') }, // słońce
  strip(0, '#7aa83e'),
  strip(1, '#6b4a2b'),
  strip(2, '#c9a64a'),
  strip(3, '#4f7f2f'),
  strip(4, '#7a5534'),
  strip(5, '#7aa83e'),
  // ciągnik: maska, kabina, okno, rura wydechowa, koła
  { inside: roundRect(0.36, 0.38, 0.78, 0.53, 0.03), color: hex('#c0392b') },
  { inside: roundRect(0.2, 0.22, 0.42, 0.53, 0.03), color: hex('#c0392b') },
  { inside: roundRect(0.24, 0.26, 0.38, 0.38, 0.015), color: hex('#9fd3ff') },
  { inside: roundRect(0.66, 0.26, 0.69, 0.39, 0.01), color: hex('#2a2a2a') },
  { inside: circle(0.3, 0.6, 0.17), color: hex('#1b1b1b') },
  { inside: circle(0.3, 0.6, 0.075), color: hex('#d9d9d9') },
  { inside: circle(0.7, 0.64, 0.11), color: hex('#1b1b1b') },
  { inside: circle(0.7, 0.64, 0.045), color: hex('#d9d9d9') },
  // grill z przodu maski
  {
    inside: poly([
      [0.76, 0.4],
      [0.8, 0.41],
      [0.8, 0.52],
      [0.76, 0.52],
    ]),
    color: hex('#8e2a20'),
  },
];

function render(size: number): Buffer {
  const ss = 4;
  const px = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (let sy = 0; sy < ss; sy++)
        for (let sx = 0; sx < ss; sx++) {
          const u = (x + (sx + 0.5) / ss) / size,
            v = (y + (sy + 0.5) / ss) / size;
          let c: RGBA = [0, 0, 0, 0];
          for (const s of shapes) if (s.inside(u, v)) c = s.color;
          // przezroczyste piksele nie zabarwiają krawędzi
          r += (c[0] * c[3]) / 255;
          g += (c[1] * c[3]) / 255;
          b += (c[2] * c[3]) / 255;
          a += c[3];
        }
      const n = ss * ss,
        i = (y * size + x) * 4;
      const al = a / n;
      px[i] = al ? Math.round((r / n) * (255 / al)) : 0;
      px[i + 1] = al ? Math.round((g / n) * (255 / al)) : 0;
      px[i + 2] = al ? Math.round((b / n) * (255 / al)) : 0;
      px[i + 3] = Math.round(al);
    }
  return png(size, px);
}

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

function png(size: number, rgba: Buffer): Buffer {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // 8 bitów
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function ico(images: { size: number; data: Buffer }[]): Buffer {
  const head = Buffer.alloc(6 + images.length * 16);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2); // typ: ikona
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach((im, i) => {
    const e = 6 + i * 16;
    head[e] = im.size >= 256 ? 0 : im.size;
    head[e + 1] = im.size >= 256 ? 0 : im.size;
    head.writeUInt16LE(1, e + 4); // płaszczyzny
    head.writeUInt16LE(32, e + 6); // bity na piksel
    head.writeUInt32LE(im.data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += im.data.length;
  });
  return Buffer.concat([head, ...images.map((i) => i.data)]);
}

const out = path.resolve('build');
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, 'icon.png'), render(512));
writeFileSync(
  path.join(out, 'icon.ico'),
  ico([16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, data: render(size) }))),
);
writeFileSync(path.resolve('public', 'favicon.png'), render(64));
console.log('Zapisano build/icon.png, build/icon.ico, public/favicon.png');
