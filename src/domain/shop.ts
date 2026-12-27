import { matchesText } from "./search";

/** Prices are integers in coins (10 coins = 1 handful). null quantity = unlimited; null price = default. */
export interface StockEntry {
  readonly uuid: string;
  readonly name: string;
  readonly img: string;
  readonly type: string;
  readonly tier: number | null;
  readonly quantity: number | null;
  readonly price: number | null;
  /** Item data of something sold to the shop; otherwise `uuid` points at the source item. */
  readonly data?: Record<string, unknown>;
  /** Compendium source of a copy. */
  readonly origin?: string | null;
}

export type Stock = Record<string, StockEntry>;

export const QUANTITY_KEYS = ["weapon", "armor", "consumable", "loot"] as const;

export interface Defaults {
  readonly quantities: Readonly<Record<string, number>>;
}

export const INITIAL_DEFAULTS: Defaults = { quantities: { weapon: 1, armor: 1, consumable: 5, loot: 1 } };

/** The base price of a stocked item, from the price book. */
export type BasePriceOf = (entry: StockEntry) => number | null;

export const priceOf = (entry: StockEntry, base: BasePriceOf): number | null => entry.price ?? base(entry);

const isCount = (x: unknown): x is number | null => x === null || (Number.isSafeInteger(x) && (x as number) >= 0);

export function isStockEntry(x: unknown): x is StockEntry {
  if (typeof x !== "object" || x === null) return false;
  const e = x as Record<string, unknown>;
  return typeof e["uuid"] === "string" && typeof e["name"] === "string" && typeof e["type"] === "string"
    && typeof e["img"] === "string" && isCount(e["tier"]) && isCount(e["quantity"]) && isCount(e["price"]);
}

/** Entries to add; items already stocked keep their quantity and price. */
export function newEntries(
  stock: Stock,
  items: readonly Pick<StockEntry, "uuid" | "name" | "img" | "type" | "tier" | "origin">[],
  defaults: Defaults,
  newId: () => string,
): Stock {
  const have = new Set(Object.values(stock).map((e) => e.uuid));
  const added: Stock = {};
  for (const { uuid, name, img, type, tier, origin } of items) {
    if (have.has(uuid)) continue;
    have.add(uuid);
    added[newId()] = { uuid, name, img, type, tier, quantity: defaults.quantities[type] ?? 1, price: null, ...(origin && { origin }) };
  }
  return added;
}

export type BulkOperation =
  | { readonly kind: "quantity"; readonly value: number | null }
  | { readonly kind: "price"; readonly value: number | null }
  | { readonly kind: "factor"; readonly value: number; readonly step: number };

/** The changed entries only. A factor applies to the effective price and skips entries without one. */
export function bulkEdit(stock: Stock, ids: Iterable<string>, operation: BulkOperation, base: BasePriceOf): Stock {
  const changed: Stock = {};
  for (const id of ids) {
    const entry = stock[id];
    if (!entry) continue;
    if (operation.kind === "quantity") changed[id] = { ...entry, quantity: operation.value };
    else if (operation.kind === "price") changed[id] = { ...entry, price: operation.value };
    else {
      const current = priceOf(entry, base);
      if (current === null) continue;
      changed[id] = { ...entry, price: Math.max(0, Math.round((current * operation.value) / operation.step) * operation.step) };
    }
  }
  return changed;
}

/** Words match name or type, or "t2" for a tier. */
export function matchesShopText(entry: StockEntry, text: string): boolean {
  const haystack = `${entry.name} ${entry.type} ${entry.tier === null ? "" : `t${entry.tier}`}`;
  return matchesText(haystack, text);
}
