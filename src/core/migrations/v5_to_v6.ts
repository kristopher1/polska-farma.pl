/** v5 → v6 (M8): zwierzęta gospodarskie (puste stado). */
export function v5_to_v6(s: Record<string, unknown>): Record<string, unknown> {
  s.animals ??= { groups: {}, pending: {}, lastCollect: {}, feedBlocked: [], lastFeed: {} };
  return s;
}
