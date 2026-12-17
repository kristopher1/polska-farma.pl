import type { MachineDef } from '../core/content/schema';

/** Ikona maszyny generowana w SVG (bez plików graficznych, bez logotypów marek). */
export function MachineIcon({ def, size = 48 }: { def: MachineDef; size?: number }) {
  const c = def.color;
  const body = (() => {
    switch (def.category) {
      case 'tractor':
        return (
          <g>
            <rect x="22" y="14" width="26" height="14" rx="3" fill={c} />
            <rect x="12" y="8" width="14" height="18" rx="2" fill={c} stroke="#0006" />
            <rect x="14" y="10" width="10" height="8" fill="#9fd3ff" opacity=".8" />
            <rect x="42" y="8" width="3" height="7" fill="#333" />
            <circle cx="18" cy="31" r="9" fill="#1a1a1a" />
            <circle cx="18" cy="31" r="4" fill="#bbb" />
            <circle cx="44" cy="33" r="6" fill="#1a1a1a" />
            <circle cx="44" cy="33" r="2.5" fill="#bbb" />
          </g>
        );
      case 'combine':
        return (
          <g>
            <rect x="8" y="10" width="38" height="18" rx="3" fill={c} />
            <rect x="34" y="4" width="10" height="10" fill="#9fd3ff" stroke="#0006" />
            <rect x="46" y="22" width="14" height="6" fill="#8a7a2a" />
            <rect x="2" y="12" width="12" height="3" fill="#555" />
            <circle cx="36" cy="32" r="7" fill="#1a1a1a" />
            <circle cx="14" cy="34" r="5" fill="#1a1a1a" />
          </g>
        );
      case 'plough':
        return (
          <g>
            <rect x="6" y="14" width="44" height="4" fill="#444" />
            {[12, 26, 40].map((x) => (
              <path key={x} d={`M${x} 18 l8 12 l-10 0 z`} fill={c} stroke="#0006" />
            ))}
          </g>
        );
      case 'seeder':
      case 'spreader':
      case 'sprayer':
        return (
          <g>
            <rect
              x="10"
              y="8"
              width="40"
              height="16"
              rx={def.category === 'sprayer' ? 8 : 2}
              fill={c}
              stroke="#0006"
            />
            <rect x="4" y="26" width="52" height="3" fill="#444" />
            <circle cx="16" cy="32" r="4" fill="#1a1a1a" />
            <circle cx="44" cy="32" r="4" fill="#1a1a1a" />
          </g>
        );
      case 'trailer':
        return (
          <g>
            <rect x="8" y="10" width="44" height="16" fill={c} stroke="#0006" />
            <rect x="2" y="22" width="8" height="2" fill="#444" />
            <circle cx="24" cy="31" r="5" fill="#1a1a1a" />
            <circle cx="38" cy="31" r="5" fill="#1a1a1a" />
          </g>
        );
      case 'mower':
        return (
          <g>
            <rect x="6" y="18" width="48" height="5" fill={c} stroke="#0006" />
            {[12, 24, 36, 48].map((x) => (
              <circle key={x} cx={x} cy="27" r="4" fill="#555" stroke="#0006" />
            ))}
            <rect x="26" y="8" width="8" height="10" fill="#444" />
          </g>
        );
      case 'tedder':
      case 'rake':
        return (
          <g>
            <rect x="28" y="6" width="4" height="16" fill="#444" />
            {(def.category === 'tedder' ? [16, 44] : [30]).map((x) => (
              <g key={x}>
                <circle cx={x} cy="24" r="11" fill="none" stroke={c} stroke-width="2.5" />
                {[0, 60, 120].map((a) => (
                  <line
                    key={a}
                    x1={x}
                    y1="24"
                    x2={x + 11 * Math.cos((a * Math.PI) / 180)}
                    y2={24 + 11 * Math.sin((a * Math.PI) / 180)}
                    stroke={c}
                    stroke-width="1.5"
                  />
                ))}
              </g>
            ))}
          </g>
        );
      case 'baler':
        return (
          <g>
            <rect
              x="10"
              y="8"
              width="34"
              height="20"
              rx={def.baleKind === 'round' ? 10 : 2}
              fill={c}
              stroke="#0006"
            />
            <rect x="2" y="22" width="10" height="2" fill="#444" />
            <rect x="40" y="26" width="16" height="4" fill="#666" />
            <circle cx="28" cy="33" r="5" fill="#1a1a1a" />
          </g>
        );
      case 'wrapper':
        return (
          <g>
            <circle cx="32" cy="20" r="11" fill="#f2f2ec" stroke={c} stroke-width="3" />
            <rect x="2" y="26" width="18" height="2" fill="#444" />
            <circle cx="32" cy="34" r="4" fill="#1a1a1a" />
          </g>
        );
      case 'loader':
        return (
          <g>
            <path d="M8 30 L30 10 L44 10" fill="none" stroke={c} stroke-width="4" />
            <path d="M44 4 L52 4 L52 22 L44 22" fill="none" stroke="#333" stroke-width="3" />
            <circle cx="47" cy="30" r="7" fill="#e3c45c" stroke="#0006" />
          </g>
        );
      default:
        return (
          <g>
            <rect x="6" y="16" width="48" height="6" fill={c} stroke="#0006" />
            {Array.from({ length: 8 }, (_, i) => (
              <rect key={i} x={8 + i * 6} y="22" width="2" height="10" fill="#555" />
            ))}
          </g>
        );
    }
  })();
  return (
    <svg viewBox="0 0 60 42" width={size} height={(size * 42) / 60} class="micon">
      {body}
    </svg>
  );
}
