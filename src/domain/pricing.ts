/*
 * Base prices, in coins (10 coins = 1 handful). The shop sells at the base price and buys at half of it.
 * To add a pricing idea (e.g. the worth of a weapon feature), write a PriceRule and put it into RULES.
 */
export interface PriceSubject {
  readonly uuid: string;
  readonly name: string;
  readonly type: string;
  readonly tier: number | null;
  /** Compendium source of a copy. */
  readonly origin?: string | null;
}

export interface PriceEntry { readonly uuid: string; readonly name: string; readonly type: string; readonly price: number }

/** What the GM has set for this world; this is also what gets exported. */
export interface PriceData {
  readonly items: readonly PriceEntry[];
  readonly types: Readonly<Record<string, number | null>>;
}

export interface PriceBook {
  readonly byUuid: ReadonlyMap<string, PriceEntry>;
  readonly byName: ReadonlyMap<string, PriceEntry>;
  readonly types: PriceData["types"];
}

export type PriceSource = "override" | "copy" | "name" | "tier" | "type";
export interface Priced { readonly price: number | null; readonly source: PriceSource | null }
export type PriceRule = (subject: PriceSubject, book: PriceBook) => Priced | null;

export type Range = readonly [min: number, max: number];

/** The rulebook's price ranges per tier, in coins. Remove or change here if they must not be shipped. */
export const TIER_RANGES: Readonly<Record<number, Range>> = { 1: [10, 50], 2: [100, 200], 3: [500, 1000], 4: [1000, 2000] };
export const TIER_AVERAGES: Readonly<Record<number, number>> =
  Object.fromEntries(Object.entries(TIER_RANGES).map(([tier, [min, max]]) => [tier, Math.floor((min + max) / 2)]));

/** A price in the range, in whole steps of `step` coins. `random` returns [0, 1). */
export const randomPrice = ([min, max]: Range, random: () => number, step: number): number =>
  min + Math.floor(random() * (Math.floor((max - min) / step) + 1)) * step;

const nameKey = (type: string, name: string): string => `${type}|${name.trim().toLocaleLowerCase()}`;
const found = (price: number | null | undefined, source: PriceSource): Priced | null =>
  price === null || price === undefined ? null : { price, source };

export const RULES: readonly PriceRule[] = [
  (s, book) => found(book.byUuid.get(s.uuid)?.price, "override"),
  (s, book) => found(s.origin ? book.byUuid.get(s.origin)?.price : null, "copy"),
  // Imported lists and owned items may carry other ids; the name then identifies the item.
  (s, book) => found(book.byName.get(nameKey(s.type, s.name))?.price, "name"),
  (s) => found(s.tier === null ? null : TIER_AVERAGES[s.tier], "tier"),
  (s, book) => found(s.tier === null ? book.types[s.type] : null, "type"),
];

export function basePrice(subject: PriceSubject, book: PriceBook): Priced {
  for (const rule of RULES) {
    const priced = rule(subject, book);
    if (priced) return priced;
  }
  return { price: null, source: null };
}

/** What a shop pays for a used item. */
export const buyBackPrice = (base: number | null): number | null => (base === null ? null : Math.floor(base / 2));

export const buildBook = (data: PriceData): PriceBook => ({
  byUuid: new Map(data.items.map((e) => [e.uuid, e])),
  byName: new Map(data.items.map((e) => [nameKey(e.type, e.name), e])),
  types: data.types,
});

/** Sets or (with null) removes overrides. */
export function withOverrides(data: PriceData, subjects: readonly PriceSubject[], price: number | null): PriceData {
  const ids = new Set(subjects.map((s) => s.uuid));
  const names = new Set(subjects.map((s) => nameKey(s.type, s.name)));
  const kept = data.items.filter((e) => !ids.has(e.uuid) && !(price === null && names.has(nameKey(e.type, e.name))));
  const added = price === null ? [] : subjects.map(({ uuid, name, type }) => ({ uuid, name, type, price }));
  return { ...data, items: [...kept, ...added] };
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;
const isPrice = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;

export function parsePriceData(x: unknown): PriceData | null {
  if (!isRecord(x) || !Array.isArray(x["items"])) return null;
  const items = (x["items"] as unknown[]).filter((e): e is PriceEntry & Record<string, unknown> =>
    isRecord(e) && typeof e["uuid"] === "string" && typeof e["name"] === "string" && typeof e["type"] === "string" && isPrice(e["price"]));
  const raw = isRecord(x["types"]) ? x["types"] : {};
  const types = Object.fromEntries(Object.entries(raw).filter((p): p is [string, number] => isPrice(p[1])));
  return { items, types };
}

/** Imported values win. Entries for unknown ids are moved to the item of the same type and name. */
export function mergePrices(current: PriceData, imported: PriceData, catalog: readonly PriceSubject[]) {
  const ids = new Set(catalog.map((c) => c.uuid));
  const byName = new Map(catalog.map((c) => [nameKey(c.type, c.name), c.uuid]));
  let unmatched = 0;
  const incoming = imported.items.map((e) => {
    if (ids.has(e.uuid)) return e;
    const uuid = byName.get(nameKey(e.type, e.name));
    if (!uuid) unmatched++;
    return uuid ? { ...e, uuid } : e;
  });
  const items = new Map([...current.items, ...incoming].map((e) => [e.uuid, e]));
  return { data: { items: [...items.values()], types: { ...current.types, ...imported.types } }, total: incoming.length, unmatched };
}
