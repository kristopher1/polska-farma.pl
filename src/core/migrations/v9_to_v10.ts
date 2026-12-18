/** v9 → v10 (M13): doświadczenie i drzewko rozwoju. */
export function v9_to_v10(s: Record<string, unknown>): Record<string, unknown> {
  s.skills ??= { xp: 0, perks: [] };
  return s;
}
