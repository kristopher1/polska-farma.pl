/** v6 → v7 (M9): pracownicy. Kandydaci pojawią się przy najbliższej dobie. */
export function v6_to_v7(s: Record<string, unknown>): Record<string, unknown> {
  s.workers ??= { staff: [], candidates: [], nextRefreshDay: 0 };
  return s;
}
