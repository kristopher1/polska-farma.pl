/**
 * v3 → v4 (M6, Etap 2): prognoza pogody i giełda maszyn używanych.
 * Prognoza uzupełnia się przy wczytaniu / następnej dobie, oferty pojawiają się z czasem.
 * Zbiornik paliwa startuje pusty – brakujące paliwo kupowane jest na stacji.
 */
export function v3_to_v4(s: Record<string, unknown>): Record<string, unknown> {
  s.weatherAhead ??= [];
  s.usedMachines ??= [];
  return s;
}
