import { isAmount } from "./money";
import type { ItemSnapshot, MovedItem } from "./transfer";

export interface HoldingRef { readonly uuid: string; readonly name: string }

export interface LedgerEntry {
  readonly id: string;
  readonly at: number;
  readonly userName: string;
  readonly from: HoldingRef | null;
  readonly to: HoldingRef | null;
  readonly moved: readonly MovedItem[];
  readonly coins: number;
  readonly reverses: string | null;
  /** A shop deal: several actors at once, shown as text and not reversible yet. */
  readonly summary?: string;
}

export function isEntry(x: unknown): x is LedgerEntry {
  if (typeof x !== "object" || x === null) return false;
  const e = x as Record<string, unknown>;
  return typeof e["id"] === "string" && Array.isArray(e["moved"]) && isAmount(e["coins"]);
}

export interface Reversal {
  readonly from: string | null;
  readonly to: string | null;
  readonly lines: { id: string; quantity: number }[];
  readonly granted: ItemSnapshot[];
  readonly coins: number;
}

/** The inverse movement. Applies deltas to current values; never restores old snapshots. */
export function reverseOf(entry: LedgerEntry): Reversal {
  const lines = new Map<string, number>();
  const granted: ItemSnapshot[] = [];
  entry.moved.forEach((item, index) => {
    if (item.targetId) {
      lines.set(item.targetId, (lines.get(item.targetId) ?? 0) + item.quantity);
    } else {
      // Discarded items no longer exist, so they are recreated from the ledger.
      const id = `ledger${index}`;
      granted.push({ id, name: item.name, quantity: item.quantity, stackKey: null, data: item.data });
      lines.set(id, item.quantity);
    }
  });
  return {
    from: entry.to?.uuid ?? null,
    to: entry.from?.uuid ?? null,
    lines: [...lines].map(([id, quantity]) => ({ id, quantity })),
    granted,
    coins: entry.coins,
  };
}
