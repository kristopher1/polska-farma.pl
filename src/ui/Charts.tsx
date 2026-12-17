import { useState } from 'preact/hooks';
import { fmtMoney } from './format';

/**
 * Wykresy finansów (SVG, bez bibliotek).
 * Paleta: sloty 1–2 palety referencyjnej dla ciemnego tła (sprawdzone walidatorem na #1c1a12):
 * niebieski i pomarańczowy – rozróżnialne także przy zaburzeniach widzenia barw.
 */
export const SERIES = ['#338ced', '#e76624'] as const;

export interface Series {
  name: string;
  points: [number, number][]; // [x (dzień), y (zł)]
}

/** Dwie linie na jednej osi (te same jednostki), legenda, podpisy na końcach, celownik z podpowiedzią. */
export function LineChart({
  series,
  xLabel,
  height = 150,
}: {
  series: Series[];
  xLabel: (x: number) => string;
  height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 320,
    H = height,
    padL = 6,
    padR = 64,
    padT = 10,
    padB = 18;
  const all = series.flatMap((s) => s.points);
  if (all.length < 2) return <p class="muted small">Wykres pojawi się po kilku dniach gry.</p>;
  const xs = all.map((p) => p[0]),
    ys = all.map((p) => p[1]);
  const x0 = Math.min(...xs),
    x1 = Math.max(...xs);
  let y0 = Math.min(0, ...ys),
    y1 = Math.max(...ys);
  if (y1 - y0 < 1) y1 = y0 + 1;
  const pad = (y1 - y0) * 0.08;
  y1 += pad;
  if (y0 < 0) y0 -= pad;
  const px = (x: number) => padL + ((x - x0) / Math.max(1, x1 - x0)) * (W - padL - padR);
  const py = (y: number) => padT + (1 - (y - y0) / (y1 - y0)) * (H - padT - padB);
  const path = (pts: [number, number][]) =>
    pts.map((p, i) => `${i ? 'L' : 'M'}${px(p[0]).toFixed(1)},${py(p[1]).toFixed(1)}`).join('');
  const ticks = [y0 < 0 ? y0 : 0, (y0 + y1) / 2, y1 - pad];
  const near = (pts: [number, number][], x: number) =>
    pts.reduce((a, p) => (Math.abs(p[0] - x) < Math.abs(a[0] - x) ? p : a), pts[0]!);
  const onMove = (e: MouseEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const fx = ((e.clientX - r.left) / r.width) * W;
    setHover(x0 + ((fx - padL) / (W - padL - padR)) * (x1 - x0));
  };
  const hx = hover !== null ? Math.max(x0, Math.min(x1, hover)) : null;
  return (
    <figure class="viz">
      <div class="legend">
        {series.map((s, i) => (
          <span key={s.name}>
            <i style={{ background: SERIES[i] }} /> {s.name}
          </span>
        ))}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        role="img"
        aria-label={series.map((s) => s.name).join(' i ')}
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={py(t)} y2={py(t)} class="grid" />
            <text x={padL} y={py(t) - 3} class="axis">
              {short(t)}
            </text>
          </g>
        ))}
        <text x={padL} y={H - 4} class="axis">
          {xLabel(x0)}
        </text>
        <text x={W - padR} y={H - 4} class="axis" text-anchor="end">
          {xLabel(x1)}
        </text>
        {series.map((s, i) => (
          <path key={s.name} d={path(s.points)} fill="none" stroke={SERIES[i]} stroke-width="2" />
        ))}
        {endLabels(series, py).map((l) => (
          <text key={l.name} x={W - padR + 6} y={l.y + 3} class="label">
            {l.name}
          </text>
        ))}
        {hx !== null && (
          <g>
            <line x1={px(hx)} x2={px(hx)} y1={padT} y2={H - padB} class="crosshair" />
            {series.map((s, i) => {
              const p = near(s.points, hx);
              return <circle key={s.name} cx={px(p[0])} cy={py(p[1])} r="4" fill={SERIES[i]} class="ring" />;
            })}
          </g>
        )}
      </svg>
      {hx !== null && (
        <div class="tip">
          <b>{xLabel(near(series[0]!.points, hx)[0])}</b>
          {series.map((s, i) => (
            <span key={s.name}>
              <i style={{ background: SERIES[i] }} /> {s.name}: {fmtMoney(near(s.points, hx)[1])}
            </span>
          ))}
        </div>
      )}
    </figure>
  );
}

/** Słupki miesięczne: przychody i koszty obok siebie, z odstępem 2 px i zaokrąglonym końcem. */
export function MonthBars({ months }: { months: { label: string; income: number; costs: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!months.length) return <p class="muted small">Brak operacji.</p>;
  const W = 320,
    H = 130,
    padT = 8,
    padB = 18;
  const max = Math.max(1, ...months.flatMap((m) => [m.income, m.costs]));
  const slot = W / months.length;
  const bw = Math.max(3, Math.min(14, (slot - 6) / 2));
  const h = (v: number) => (v / max) * (H - padT - padB);
  const base = H - padB;
  const bar = (x: number, v: number, color: string) => {
    const hh = Math.max(v > 0 ? 1.5 : 0, h(v));
    const r = Math.min(4, bw / 2, hh);
    // zaokrąglony tylko koniec z danymi, podstawa płaska na osi
    return (
      <path
        d={`M${x},${base} V${base - hh + r} Q${x},${base - hh} ${x + r},${base - hh} H${x + bw - r} Q${x + bw},${base - hh} ${x + bw},${base - hh + r} V${base} Z`}
        fill={color}
      />
    );
  };
  const m = hover !== null ? months[hover] : null;
  return (
    <figure class="viz">
      <div class="legend">
        <span>
          <i style={{ background: SERIES[0] }} /> Przychody
        </span>
        <span>
          <i style={{ background: SERIES[1] }} /> Koszty
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Przychody i koszty w miesiącach">
        <line x1="0" x2={W} y1={base} y2={base} class="grid" />
        {months.map((mo, i) => {
          const cx = i * slot + slot / 2;
          return (
            <g key={mo.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={i * slot} y="0" width={slot} height={H} fill="transparent" />
              {bar(cx - bw - 1, mo.income, SERIES[0])}
              {bar(cx + 1, mo.costs, SERIES[1])}
              {(months.length <= 6 || i % 2 === months.length % 2) && (
                <text x={cx} y={H - 4} class="axis" text-anchor="middle">
                  {mo.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {m && (
        <div class="tip">
          <b>{m.label}</b>
          <span>
            <i style={{ background: SERIES[0] }} /> Przychody: {fmtMoney(m.income)}
          </span>
          <span>
            <i style={{ background: SERIES[1] }} /> Koszty: {fmtMoney(m.costs)}
          </span>
          <span>Wynik: {fmtMoney(m.income - m.costs)}</span>
        </div>
      )}
    </figure>
  );
}

/** Podpisy serii na końcu linii, rozsunięte, gdy końce leżą blisko siebie. */
function endLabels(series: Series[], py: (y: number) => number) {
  const ls = series
    .filter((s) => s.points.length)
    .map((s) => ({ name: s.name, y: py(s.points[s.points.length - 1]![1]) }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < ls.length; i++) if (ls[i]!.y - ls[i - 1]!.y < 12) ls[i]!.y = ls[i - 1]!.y + 12;
  return ls;
}

function short(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e6) return `${(v / 1e6).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} mln`;
  if (a >= 1e3) return `${(v / 1e3).toLocaleString('pl-PL', { maximumFractionDigits: 0 })} tys.`;
  return Math.round(v).toString();
}
