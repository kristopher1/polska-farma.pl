import { TICKS_PER_HOUR } from '../core/time';
export { fmtMoney, fmtAmount } from '../core/ctx';

export const fmtHa = (ha: number) =>
  `${ha.toLocaleString('pl-PL', { minimumFractionDigits: 4, maximumFractionDigits: 4 })} ha`;
export function fmtTicks(ticks: number): string {
  const totalMin = Math.max(0, Math.round((ticks / TICKS_PER_HOUR) * 60));
  const d = Math.floor(totalMin / 1440),
    h = Math.floor((totalMin % 1440) / 60),
    m = totalMin % 60;
  if (d) return `${d} d ${h} h`;
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}
export function fmtHours(h: number): string {
  return fmtTicks(h * TICKS_PER_HOUR);
}
