export const FACETS = ["type", "tier", "source", "trait", "range", "damage", "burden", "features", "tags"] as const;
export type FacetKey = (typeof FACETS)[number];

export interface CatalogItem {
  readonly uuid: string;
  readonly name: string;
  readonly img: string;
  readonly type: string;
  /** Only weapons and armor have a tier. */
  readonly tier: number | null;
  readonly source: string;
  readonly trait: string | null;
  readonly range: string | null;
  readonly damage: readonly string[];
  readonly burden: string | null;
  readonly features: readonly string[];
  /** Compendium source of a copy. */
  readonly origin?: string | null;
  /** The GM's own tags, filled in before searching. */
  readonly tags?: readonly string[];
  /** Base price in coins, filled in before searching. */
  readonly price?: number | null;
  readonly priceSource?: string | null;
}

export type SortKey = "name" | "type" | "tier" | "source" | "trait" | "range" | "price";

export interface Query {
  text: string;
  /** Values within a facet are alternatives; facets combine with AND. */
  facets: Partial<Record<FacetKey, string[]>>;
  /** Whether items without a tier pass a tier filter. */
  includeUntiered: boolean;
  hideStocked: boolean;
  sort: { key: SortKey; ascending: boolean };
  priceMin: number | null;
  priceMax: number | null;
  /** Only items without a price. A price of 0 is a price. */
  missingPrice: boolean;
  /** Whether an item needs any or all of the ticked tags. */
  tagMode: "any" | "all";
  untagged: boolean;
}

export const emptyQuery = (): Query =>
  ({ text: "", facets: {}, includeUntiered: true, hideStocked: false, sort: { key: "name", ascending: true },
    priceMin: null, priceMax: null, missingPrice: false, tagMode: "any", untagged: false });

export function valuesOf(item: CatalogItem, key: FacetKey): readonly string[] {
  if (key === "damage" || key === "features") return item[key];
  if (key === "tags") return item.tags ?? [];
  const value = item[key];
  return value === null ? [] : [String(value)];
}

/** All words must occur in the name; a leading minus excludes a word. */
export function matchesText(name: string, text: string): boolean {
  const haystack = name.toLocaleLowerCase();
  return text.toLocaleLowerCase().split(/\s+/).filter(Boolean).every((word) =>
    word.startsWith("-") && word.length > 1 ? !haystack.includes(word.slice(1)) : haystack.includes(word));
}

function passes(item: CatalogItem, key: FacetKey, query: Query): boolean {
  const wanted = query.facets[key];
  if (!wanted?.length) return true;
  if (key === "tier" && item.tier === null) return query.includeUntiered;
  if (key === "tags" && query.tagMode === "all") return wanted.every((v) => valuesOf(item, key).includes(v));
  return valuesOf(item, key).some((v) => wanted.includes(v));
}

function passesPrice(item: CatalogItem, query: Query): boolean {
  const price = item.price ?? null;
  if (query.missingPrice) return price === null;
  if (query.priceMin === null && query.priceMax === null) return true;
  return price !== null && price >= (query.priceMin ?? 0) && price <= (query.priceMax ?? Infinity);
}

export interface SearchResult<T extends CatalogItem = CatalogItem> {
  readonly rows: T[];
  /** Per facet: how many items each value would match, given every other filter. */
  readonly counts: Record<FacetKey, Map<string, number>>;
}

export function search<T extends CatalogItem>(items: readonly T[], query: Query, stocked: ReadonlySet<string>): SearchResult<T> {
  const counts = Object.fromEntries(FACETS.map((f) => [f, new Map<string, number>()])) as Record<FacetKey, Map<string, number>>;
  const rows: T[] = [];
  const count = (item: CatalogItem, key: FacetKey): void => {
    for (const v of valuesOf(item, key)) counts[key].set(v, (counts[key].get(v) ?? 0) + 1);
  };

  for (const item of items) {
    if (query.hideStocked && stocked.has(item.uuid)) continue;
    if (!matchesText(item.name, query.text) || !passesPrice(item, query) || (query.untagged && item.tags?.length)) continue;
    const failed = FACETS.filter((f) => !passes(item, f, query));
    if (failed.length === 0) {
      rows.push(item);
      for (const f of FACETS) count(item, f);
    } else if (failed.length === 1 && !(failed[0] === "tags" && query.tagMode === "all")) {
      // In "all" mode another tag can only narrow the result, so non-matching items are not counted.
      count(item, failed[0]!);
    }
  }

  const { key, ascending } = query.sort;
  const direction = ascending ? 1 : -1;
  rows.sort((a, b) =>
    direction * String(a[key] ?? "").localeCompare(String(b[key] ?? ""), undefined, { numeric: true })
    || a.name.localeCompare(b.name) || a.uuid.localeCompare(b.uuid));
  return { rows, counts };
}
