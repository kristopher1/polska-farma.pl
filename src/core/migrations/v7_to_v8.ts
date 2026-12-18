/** v7 → v8 (M10): kredyty i dopłaty. */
export function v7_to_v8(s: Record<string, unknown>): Record<string, unknown> {
  s.finance ??= { loans: [], claims: [] };
  return s;
}
