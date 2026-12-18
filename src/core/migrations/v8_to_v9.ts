/** v8 → v9 (M12): wieś – sąsiedzi, przetargi, pola scalone (sąsiedzi przypisywani przy wczytaniu). */
export function v8_to_v9(s: Record<string, unknown>): Record<string, unknown> {
  s.village ??= { farmers: [], tenders: [], nextTenderTick: 0, groups: {} };
  return s;
}
