/**
 * v2 → v3 (M4): poziom trudności i samouczek.
 * Istniejące zapisy dostają poziom „normalny” i nie pokazują samouczka.
 */
export function v2_to_v3(s: Record<string, unknown>): Record<string, unknown> {
  const meta = (s.meta ?? {}) as Record<string, unknown>;
  meta.difficulty ??= 'normal';
  s.meta = meta;
  s.tutorial ??= null;
  return s;
}
