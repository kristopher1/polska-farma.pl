/**
 * v4 → v5 (M7): siedlisko i budowa. Budynki startowe (dom, zbiornik ON) stawia
 * `ensureFarmyard` przy wczytaniu – migracja nie zna geometrii świata. Zapasy ponad
 * pojemność magazynów zostają; limit dotyczy tylko nowych dostaw do magazynu.
 */
export function v4_to_v5(s: Record<string, unknown>): Record<string, unknown> {
  s.buildings ??= [];
  return s;
}
