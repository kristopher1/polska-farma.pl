import type { Ctx, Result } from '../ctx';
import { fail, log, ok } from '../ctx';
import type { PerkDef, PerkKind } from '../content/schema';

/**
 * Doświadczenie gospodarza i drzewko rozwoju. XP za prace polowe i sprzedaż; każdy poziom
 * daje punkt na umiejętność. Efekty czytane przez `perk(ctx, kind)` w systemach gry.
 */

export function skillsState(ctx: Ctx) {
  return (ctx.state.skills ??= { xp: 0, perks: [] });
}

/** XP potrzebne do osiągnięcia poziomu L. */
export function xpForLevel(ctx: Ctx, level: number): number {
  return (ctx.content.balance.skills.levelXp * level * (level + 1)) / 2;
}

export function level(ctx: Ctx): number {
  const xp = skillsState(ctx).xp;
  let l = 0;
  while (xp >= xpForLevel(ctx, l + 1)) l++;
  return l;
}

export function freePoints(ctx: Ctx): number {
  return level(ctx) - skillsState(ctx).perks.length;
}

export function addXp(ctx: Ctx, amount: number): void {
  if (!(amount > 0)) return;
  const s = skillsState(ctx);
  s.xp = Math.round((s.xp + amount) * 10) / 10;
}

/** Codziennie: komunikat o awansie (XP przybywa w wielu miejscach). */
export function skillsDaily(ctx: Ctx): void {
  const s = skillsState(ctx);
  const l = level(ctx);
  if (l > (s.notified ?? 0)) {
    s.notified = l;
    log(
      ctx,
      `Awans: gospodarz osiągnął poziom ${l}. Masz punkt do wydania w drzewku rozwoju (panel Rozwój).`,
      'good',
    );
  }
}

/** Suma efektów wykupionych umiejętności danego rodzaju (0 = brak). */
export function perk(ctx: Ctx, kind: PerkKind): number {
  const owned = ctx.state.skills?.perks;
  if (!owned?.length) return 0;
  let v = 0;
  for (const p of ctx.content.skills.perks)
    if (p.effect.kind === kind && owned.includes(p.id)) v += p.effect.value;
  return v;
}

export function perkBlocker(ctx: Ctx, p: PerkDef): string | null {
  const s = skillsState(ctx);
  if (s.perks.includes(p.id)) return 'Już masz tę umiejętność.';
  const prev = ctx.content.skills.perks.find((x) => x.branch === p.branch && x.tier === p.tier - 1);
  if (prev && !s.perks.includes(prev.id)) return `Najpierw: ${prev.name}.`;
  if (freePoints(ctx) <= 0) return 'Brak wolnych punktów – zdobądź kolejny poziom.';
  return null;
}

export function learnPerk(ctx: Ctx, id: string): Result {
  const p = ctx.content.skills.perks.find((x) => x.id === id);
  if (!p) return fail('Nie ma takiej umiejętności.');
  const block = perkBlocker(ctx, p);
  if (block) return fail(block);
  skillsState(ctx).perks.push(id);
  log(ctx, `Nowa umiejętność: ${p.name} – ${p.desc}`, 'good');
  return ok();
}
