/**
 * Ikony interfejsu – własny, spójny zestaw liniowy (24×24, kolor z `currentColor`).
 * Zastępuje emoji w nawigacji i paskach: wyglądają tak samo na każdym systemie.
 */
const P: Record<string, string> = {
  dashboard: 'M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-4H4zM14 8h6V4h-6z',
  build: 'M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6M12 5V3',
  animals:
    'M7 6c-1.5 0-3 1-3 3l1 3M17 6c1.5 0 3 1 3 3l-1 3M7 6h10l1 6v4a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4v-4zM10 15h.01M14 15h.01',
  workers:
    'M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM20 20v-1.5a3.5 3.5 0 0 0-2.5-3.4M15.5 4.2a3.5 3.5 0 0 1 0 6.6',
  bank: 'M3 10h18M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18M12 3l9 5H3z',
  village: 'M3 21V11l5-4 5 4v10M13 21v-7l4-3 4 3v7M6 21v-4h4v4M2 21h20',
  skills: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z',
  tractor:
    'M3 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0M15 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0M6 14V7h6l2 5h5a2 2 0 0 1 2 2v3h-2M9 17h6M8 7V4',
  storage: 'M3 9l9-5 9 5v11H3zM7 20v-7h10v7M7 16h10',
  market: 'M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7',
  shop: 'M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6M9 21h.01M18 21h.01',
  jobs: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  finance: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  fields: 'M3 4h18v16H3zM3 9.5h18M3 15h18M9 4v16',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01',
  log: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  settings:
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  save: 'M5 3h11l3 3v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM8 3v5h7V3M8 21v-7h8v7',
  pause: 'M8 5v14M16 5v14',
  play: 'M7 4l12 8-12 8z',
  skip: 'M5 5l8 7-8 7zM14 5l8 7-8 7z',
  calendar: 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4',
  coins:
    'M9 8a6 3 0 1 0 12 0 6 3 0 1 0-12 0M9 8v4c0 1.7 2.7 3 6 3s6-1.3 6-3V8M3 12c0 1.7 2.7 3 6 3M3 12V8c0-1.7 2.7-3 6-3M3 16c0 1.7 2.7 3 6 3',
  chevron: 'M6 9l6 6 6-6',
  close: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  home: 'M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6',
  layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5M3 17l9 5 9-5',
  sunny:
    'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  cloudy: 'M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z',
  rain: 'M7 14h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 5.5 4.3 4.3 0 0 0 7 14zM8 18l-1 3M12 18l-1 3M16 18l-1 3',
  snow: 'M7 14h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 5.5 4.3 4.3 0 0 0 7 14zM8 18h.01M12 20h.01M16 18h.01M10 22h.01M14 22h.01',
  fog: 'M4 9h16M2 13h20M5 17h14M8 21h8',
  storm: 'M7 14h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 5.5 4.3 4.3 0 0 0 7 14zM13 14l-3 4h4l-3 4',
};

export type IconName = keyof typeof P;

export function Icon({ name, size = 18, class: cls }: { name: IconName; size?: number; class?: string }) {
  return (
    <svg
      class={`ico ${cls ?? ''}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d={P[name]} />
    </svg>
  );
}

/** Znak gry: kłos w zaokrąglonym kwadracie z gradientem motywu. */
export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" class="logo-mark">
      <defs>
        <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="var(--accent)" />
          <stop offset="1" stop-color="var(--accent2)" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#lg)" />
      <g fill="none" stroke="#1a1408" stroke-width="2" stroke-linecap="round">
        <path d="M16 26V9" />
        <path d="M16 13c-3 0-5-2-5-4 3 0 5 2 5 4zM16 13c3 0 5-2 5-4-3 0-5 2-5 4zM16 18c-3 0-5-2-5-4 3 0 5 2 5 4zM16 18c3 0 5-2 5-4-3 0-5 2-5 4zM16 23c-3 0-5-2-5-4 3 0 5 2 5 4zM16 23c3 0 5-2 5-4-3 0-5 2-5 4z" />
      </g>
    </svg>
  );
}
