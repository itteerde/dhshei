import { EMPTY, type Denomination, type Purse, isAmount, pay, receive, total } from "./money";

export interface ItemSnapshot {
  readonly id: string;
  readonly name: string;
  readonly quantity: number;
  /** Items with equal keys may stack; null never stacks. */
  readonly stackKey: string | null;
  readonly data: Readonly<Record<string, unknown>>;
}

export interface Holding {
  readonly purse: Purse;
  readonly items: readonly ItemSnapshot[];
}

/** A null holding is a source (from) or a sink (to). */
export interface TransferInput {
  readonly from: Holding | null;
  readonly to: Holding | null;
  /** For a source, the items being granted, with their snapshots. */
  readonly granted: readonly ItemSnapshot[];
  readonly lines: readonly { readonly id: string; readonly quantity: number }[];
  readonly coins: number;
  readonly enabled: readonly Denomination[];
  readonly newId: () => string;
}

export interface SidePlan {
  create: { id: string; quantity: number; data: Readonly<Record<string, unknown>> }[];
  update: { id: string; quantity: number }[];
  remove: string[];
  purse: Purse | null;
}

export interface MovedItem {
  readonly name: string;
  readonly quantity: number;
  readonly targetId: string | null;
  readonly data: Readonly<Record<string, unknown>>;
}

export type TransferError = "empty" | "invalid" | "missingItem" | "notEnough" | "notEnoughGold";
export type TransferResult =
  | { readonly ok: true; readonly from: SidePlan; readonly to: SidePlan; readonly moved: readonly MovedItem[] }
  | { readonly ok: false; readonly code: TransferError };

const side = (): SidePlan => ({ create: [], update: [], remove: [], purse: null });
const fail = (code: TransferError): TransferResult => ({ ok: false, code });

export function planTransfer(input: TransferInput): TransferResult {
  const { from, to, lines, coins, enabled } = input;
  if ((!from && !to) || !isAmount(coins)) return fail("invalid");
  if (lines.length === 0 && coins === 0) return fail("empty");
  if (lines.some((l) => !isAmount(l.quantity) || l.quantity === 0)) return fail("invalid");
  if (new Set(lines.map((l) => l.id)).size !== lines.length) return fail("invalid");

  const out = side();
  const into = side();
  const moved: MovedItem[] = [];
  const pool = from ? from.items : input.granted;
  const stacks = new Map<string, { id: string; quantity: number; isNew: boolean }>();
  for (const item of to?.items ?? []) {
    if (item.stackKey !== null) stacks.set(item.stackKey, { id: item.id, quantity: item.quantity, isNew: false });
  }

  for (const line of lines) {
    const item = pool.find((i) => i.id === line.id);
    if (!item) return fail("missingItem");
    if (from) {
      if (line.quantity > item.quantity) return fail("notEnough");
      if (line.quantity === item.quantity) out.remove.push(item.id);
      else out.update.push({ id: item.id, quantity: item.quantity - line.quantity });
    }

    let targetId: string | null = null;
    if (to) {
      const stack = item.stackKey === null ? undefined : stacks.get(item.stackKey);
      if (stack) {
        stack.quantity += line.quantity;
        targetId = stack.id;
        const pending = stack.isNew ? into.create.find((c) => c.id === stack.id) : into.update.find((u) => u.id === stack.id);
        if (pending) pending.quantity = stack.quantity;
        else into.update.push({ id: stack.id, quantity: stack.quantity });
      } else if (item.stackKey !== null) {
        targetId = input.newId();
        into.create.push({ id: targetId, quantity: line.quantity, data: item.data });
        stacks.set(item.stackKey, { id: targetId, quantity: line.quantity, isNew: true });
      } else {
        for (let n = 0; n < line.quantity; n++) {
          const id = input.newId();
          into.create.push({ id, quantity: 1, data: item.data });
          // One ledger line per copy, so a reversal can find each of them.
          moved.push({ name: item.name, quantity: 1, targetId: id, data: item.data });
        }
        continue;
      }
    }
    moved.push({ name: item.name, quantity: line.quantity, targetId, data: item.data });
  }

  if (coins > 0) {
    if (from) {
      out.purse = pay(from.purse, coins, enabled);
      if (!out.purse) return fail("notEnoughGold");
    }
    if (to) into.purse = receive(to.purse, split(coins, enabled), enabled);
  }
  return { ok: true, from: out, to: into, moved };
}

/** Expresses an amount in enabled units, largest first; any rest stays in coins. */
export function split(amount: number, enabled: readonly Denomination[]): Purse {
  const purse = { ...EMPTY };
  let rest = amount;
  for (const [d, value] of [["chests", 1000], ["bags", 100], ["handfuls", 10]] as const) {
    if (!enabled.includes(d)) continue;
    purse[d] = Math.floor(rest / value);
    rest -= purse[d] * value;
  }
  purse.coins = rest;
  return total(purse) === amount ? purse : EMPTY;
}
