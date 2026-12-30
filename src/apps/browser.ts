/* Search and filter state shared by the item search and the trading table. */
import { facetLabel } from "../adapters/catalog";
import { t } from "../constants";
import { FACETS, NO_TIER, emptyQuery, search, type CatalogItem, type FacetKey, type Query, type SortKey } from "../domain/search";
import { fromInput, toInput } from "./money";

export class Browser {
  query: Query = emptyQuery();
  page = 0;
  #open = new Set<string>(["type", "tier", "tags"]);

  constructor(readonly pageSize: number) {}

  load(query: Partial<Query>): void {
    this.query = { ...emptyQuery(), ...structuredClone(query) };
    this.page = 0;
  }

  label(facet: FacetKey, value: string): string {
    if (facet === "tier") return value === NO_TIER ? t("Facet.noTier") : value;
    return facet === "source" || facet === "tags" ? value : facetLabel(facet, value);
  }

  view<T extends CatalogItem>(items: readonly T[], stocked: ReadonlySet<string> = new Set()) {
    const { rows, counts } = search(items, this.query, stocked);
    const pages = Math.max(1, Math.ceil(rows.length / this.pageSize));
    this.page = Math.max(0, Math.min(this.page, pages - 1));
    const facets = FACETS.map((key) => {
      const wanted = this.query.facets[key] ?? [];
      const values = [...new Set([...counts[key].keys(), ...wanted])]
        .map((value) => ({ value, key, label: this.label(key, value), count: counts[key].get(value) ?? 0, checked: wanted.includes(value) }))
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
      return { key, title: t(`Facet.${key}`), values, open: this.#open.has(key), modes: key === "tags", all: this.query.tagMode === "all" };
    }).filter((f) => f.values.length);
    return {
      all: rows,
      shown: rows.slice(this.page * this.pageSize, (this.page + 1) * this.pageSize),
      facets,
      chips: facets.flatMap((f) => f.values.filter((v) => v.checked)),
      query: this.query,
      priceMin: toInput(this.query.priceMin),
      priceMax: toInput(this.query.priceMax),
      total: rows.length,
      page: this.page + 1,
      pages,
    };
  }

  /** Handles a filter control. Returns false if the field is not one. */
  change(field: HTMLInputElement): boolean {
    const { facet } = field.dataset;
    if (facet) {
      const key = facet as FacetKey;
      const rest = (this.query.facets[key] ?? []).filter((v) => v !== field.value);
      this.query.facets[key] = field.checked ? [...rest, field.value] : rest;
    } else if (field.name === "hideStocked" || field.name === "missingPrice") {
      this.query[field.name] = field.checked;
    } else if (field.name === "untagged") {
      this.query.untagged = field.checked;
      if (field.checked) delete this.query.facets.tags;
    } else if (field.name === "tagMode") {
      this.query.tagMode = field.value === "all" ? "all" : "any";
    } else if (field.name === "priceMin" || field.name === "priceMax") {
      this.query[field.name] = fromInput(field.value);
    } else return false;
    this.page = 0;
    return true;
  }

  /** Remembers which filter groups are open. "toggle" does not bubble, hence the capture phase. */
  watch(element: HTMLElement): void {
    element.addEventListener("toggle", (event) => {
      const group = event.target as HTMLDetailsElement;
      const key = group.dataset["group"];
      if (!key) return;
      if (group.open) this.#open.add(key);
      else this.#open.delete(key);
    }, true);
  }

  drop(key: FacetKey, value: string): void {
    this.query.facets[key] = (this.query.facets[key] ?? []).filter((v) => v !== value);
    this.page = 0;
  }
  sort(key: SortKey): void {
    this.query.sort = { key, ascending: this.query.sort.key === key ? !this.query.sort.ascending : true };
    this.page = 0;
  }
}
