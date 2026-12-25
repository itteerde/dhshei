export const FACETS = ["type", "tier", "source", "trait", "range", "damage", "burden", "features"] as const;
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
}

export type SortKey = "name" | "type" | "tier" | "source" | "trait" | "range";

export interface Query {
  text: string;
  /** Values within a facet are alternatives; facets combine with AND. */
  facets: Partial<Record<FacetKey, string[]>>;
  /** Whether items without a tier pass a tier filter. */
  includeUntiered: boolean;
  hideStocked: boolean;
  sort: { key: SortKey; ascending: boolean };
}

export const emptyQuery = (): Query =>
  ({ text: "", facets: {}, includeUntiered: true, hideStocked: false, sort: { key: "name", ascending: true } });

export function valuesOf(item: CatalogItem, key: FacetKey): readonly string[] {
  if (key === "damage" || key === "features") return item[key];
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
  return valuesOf(item, key).some((v) => wanted.includes(v));
}

export interface SearchResult {
  readonly rows: CatalogItem[];
  /** Per facet: how many items each value would match, given every other filter. */
  readonly counts: Record<FacetKey, Map<string, number>>;
}

export function search(items: readonly CatalogItem[], query: Query, stocked: ReadonlySet<string>): SearchResult {
  const counts = Object.fromEntries(FACETS.map((f) => [f, new Map<string, number>()])) as Record<FacetKey, Map<string, number>>;
  const rows: CatalogItem[] = [];
  const count = (item: CatalogItem, key: FacetKey): void => {
    for (const v of valuesOf(item, key)) counts[key].set(v, (counts[key].get(v) ?? 0) + 1);
  };

  for (const item of items) {
    if (query.hideStocked && stocked.has(item.uuid)) continue;
    if (!matchesText(item.name, query.text)) continue;
    const failed = FACETS.filter((f) => !passes(item, f, query));
    if (failed.length === 0) {
      rows.push(item);
      for (const f of FACETS) count(item, f);
    } else if (failed.length === 1) count(item, failed[0]!);
  }

  const { key, ascending } = query.sort;
  const direction = ascending ? 1 : -1;
  rows.sort((a, b) =>
    direction * String(a[key] ?? "").localeCompare(String(b[key] ?? ""), undefined, { numeric: true })
    || a.name.localeCompare(b.name) || a.uuid.localeCompare(b.uuid));
  return { rows, counts };
}
