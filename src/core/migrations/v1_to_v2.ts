/**
 * v1 → v2 (M3): rynek ziemi z indeksem cen, dzierżawy, migawki finansowe.
 * Dodaje pola z wartościami domyślnymi; nic nie usuwa.
 */
export function v1_to_v2(s: Record<string, unknown>): Record<string, unknown> {
  const parcels = (s.parcels ?? {}) as Record<string, Record<string, unknown>>;
  for (const p of Object.values(parcels)) p.leaseOffer ??= 0;
  s.economy ??= { landIndex: 1, landHistory: [], daily: [] };
  return s;
}
