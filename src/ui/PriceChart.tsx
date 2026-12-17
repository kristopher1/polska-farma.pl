/** Lekki wykres liniowy SVG (historia cen dziennych). */
export function PriceChart({
  data,
  width = 300,
  height = 90,
  unit = 'zł/t',
}: {
  data: [number, number][];
  width?: number;
  height?: number;
  unit?: string;
}) {
  if (data.length < 2) return <p class="muted small">Brak danych.</p>;
  const xs = data.map((d) => d[0]),
    ys = data.map((d) => d[1]);
  const x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys) * 0.98,
    y1 = Math.max(...ys) * 1.02;
  const px = (x: number) => ((x - x0) / Math.max(1, x1 - x0)) * (width - 4) + 2;
  const py = (y: number) => height - 14 - ((y - y0) / Math.max(1e-9, y1 - y0)) * (height - 20);
  const path = data.map((d, i) => `${i ? 'L' : 'M'}${px(d[0]).toFixed(1)},${py(d[1]).toFixed(1)}`).join('');
  const last = ys[ys.length - 1]!;
  return (
    <svg
      class="chart"
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      height={height}
      role="img"
      aria-label="Wykres cen"
    >
      <path
        d={`${path}L${px(x1)},${height - 14}L${px(x0)},${height - 14}Z`}
        fill="var(--accent)"
        opacity=".12"
      />
      <path d={path} fill="none" stroke="var(--accent)" stroke-width="1.6" />
      <circle cx={px(x1)} cy={py(last)} r="3" fill="var(--accent)" />
      <text x="2" y={height - 2} class="ax">
        {Math.round(y0)}
      </text>
      <text x={width - 2} y="10" text-anchor="end" class="ax">
        {Math.round(y1)} {unit}
      </text>
    </svg>
  );
}
