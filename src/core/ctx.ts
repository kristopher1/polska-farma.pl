import type { Content } from './content/content';
import type { DomainEvent } from './events';
import type { GameState, LedgerCategory } from './state';
import type { WorldIndex } from './world';

/** Kontekst jednej operacji na stanie: komendy i systemy dopisują zdarzenia do `events`. */
export interface Ctx {
  state: GameState;
  content: Content;
  world: WorldIndex;
  events: DomainEvent[];
}

export type Result = { ok: true; message?: string } | { ok: false; error: string };
export const ok = (message?: string): Result => (message ? { ok: true, message } : { ok: true });
export const fail = (error: string): Result => ({ ok: false, error });

export function newId(ctx: Ctx, prefix: string): string {
  return `${prefix}${ctx.state.nextId++}`;
}

export function log(ctx: Ctx, text: string, kind: 'info' | 'good' | 'bad' = 'info'): void {
  const tick = ctx.state.clock.tick;
  ctx.state.log.unshift({ tick, text, kind });
  if (ctx.state.log.length > 200) ctx.state.log.length = 200;
  ctx.events.push({ type: 'Log', text, kind, tick });
}

export function addCash(ctx: Ctx, amount: number, category: LedgerCategory, note: string): void {
  const v = Math.round(amount * 100) / 100;
  if (v === 0) return;
  ctx.state.cash = Math.round((ctx.state.cash + v) * 100) / 100;
  ctx.state.ledger.push({ tick: ctx.state.clock.tick, amount: v, category, note });
  // doświadczenie handlowe: sprzedaż płodów i w sklepie
  if (v > 0 && (category === 'sale' || category === 'shop') && ctx.state.skills)
    ctx.state.skills.xp =
      Math.round((ctx.state.skills.xp + v / ctx.content.balance.skills.xpPerSaleZl) * 10) / 10;
  if (ctx.state.ledger.length > 2000) ctx.state.ledger.splice(0, ctx.state.ledger.length - 2000);
  ctx.events.push({ type: 'MoneyChanged', amount: v, balance: ctx.state.cash, reason: note });
}

export function addInventory(ctx: Ctx, commodity: string, amount: number): void {
  const inv = ctx.state.inventory;
  const v = Math.round(((inv[commodity] ?? 0) + amount) * 1000) / 1000;
  if (v <= 1e-9) delete inv[commodity];
  else inv[commodity] = v;
}

export function fmtMoney(n: number): string {
  return `${Math.round(n).toLocaleString('pl-PL')} zł`;
}
export function fmtAmount(n: number, unit: string): string {
  const digits = unit === 't' ? 2 : 0;
  return `${n.toLocaleString('pl-PL', { maximumFractionDigits: digits, minimumFractionDigits: 0 })} ${unit}`;
}
