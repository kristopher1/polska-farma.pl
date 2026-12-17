export type Theme = 'yellow' | 'green' | 'red' | 'blue';
export const THEME_NAMES: Record<Theme, string> = {
  yellow: 'Żółty',
  green: 'Zielony',
  red: 'Czerwony',
  blue: 'Niebieski',
};
export function applyTheme(t: Theme): void {
  document.documentElement.dataset.theme = t;
}
