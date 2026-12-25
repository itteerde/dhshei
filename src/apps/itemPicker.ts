/*
 * Search window over all items. It knows its target only through PickerTarget,
 * so shops, rewards or anything else can use it.
 */
import { clearCatalog, facetLabel, loadCatalog } from "../adapters/catalog";
import { SEARCHES_SETTING } from "../adapters/shopStore";
import { MODULE_ID, t, template } from "../constants";
import { FACETS, emptyQuery, search, type CatalogItem, type FacetKey, type Query, type SortKey } from "../domain/search";

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;
const PAGE = 100;

export interface PickerTarget {
  label(): string;
  /** UUIDs the target already holds. */
  stocked(): ReadonlySet<string>;
  /** Returns how many were added. */
  add(items: readonly CatalogItem[]): Promise<number>;
}

interface SavedSearch { name: string; query: Query }

const readSearches = (): SavedSearch[] => {
  const raw = game.settings.get(MODULE_ID, SEARCHES_SETTING);
  return Array.isArray(raw) ? (raw as SavedSearch[]).filter((s) => typeof s?.name === "string" && !!s.query?.facets) : [];
};

export class ItemPicker extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-picker`,
    classes: [MODULE_ID, "dhshei-picker"],
    window: { title: "DHSHEI.Picker.title", resizable: true },
    position: { width: 900, height: 640 },
    actions: {
      chip: ItemPicker.chip, clearFilters: ItemPicker.clearFilters, sort: ItemPicker.sort, page: ItemPicker.page,
      selectAll: ItemPicker.selectAll, selectNone: ItemPicker.selectNone, addOne: ItemPicker.addOne,
      addSelected: ItemPicker.addSelected, addAll: ItemPicker.addAll,
      save: ItemPicker.save, forget: ItemPicker.forget, reload: ItemPicker.reload,
    },
  };
  static PARTS = {
    search: { template: template("picker-search") },
    facets: { template: template("picker-facets"), scrollable: [""] },
    results: { template: template("picker-results"), scrollable: [".dhshei-scroll"] },
  };

  static #instance: ItemPicker | null = null;

  #target!: PickerTarget;
  #query: Query = emptyQuery();
  #selected = new Set<string>();
  #page = 0;
  #saved = "";
  #open = new Set<string>(["type", "tier"]);
  #items: CatalogItem[] = [];
  #rows: CatalogItem[] = [];
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** One window; opening it again points it at the new target. */
  static async open(target: PickerTarget): Promise<void> {
    const app = (ItemPicker.#instance ??= new ItemPicker());
    app.#target = target;
    await app.render({ force: true });
  }

  static retarget(target: PickerTarget): void {
    const app = ItemPicker.#instance;
    if (!app?.rendered) return;
    app.#target = target;
    void app.render();
  }

  static refresh(): void {
    const app = ItemPicker.#instance;
    if (app?.rendered) void app.render({ parts: ["facets", "results"] });
  }

  static dismiss(): void {
    if (ItemPicker.#instance?.rendered) void ItemPicker.#instance.close();
  }

  override async _prepareContext(options: object) {
    this.#items = await loadCatalog();
    const stocked = this.#target.stocked();
    const { rows, counts } = search(this.#items, this.#query, stocked);
    this.#rows = rows;
    const pages = Math.max(1, Math.ceil(rows.length / PAGE));
    this.#page = Math.min(this.#page, pages - 1);

    const facets = FACETS.map((key) => {
      const wanted = this.#query.facets[key] ?? [];
      const values = [...new Set([...counts[key].keys(), ...wanted])]
        .map((value) => ({ value, key, label: this.#label(key, value), count: counts[key].get(value) ?? 0, checked: wanted.includes(value) }))
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
      return { key, title: t(`Facet.${key}`), values, open: wanted.length > 0 || this.#open.has(key) };
    }).filter((f) => f.values.length);

    return {
      ...(await super._prepareContext(options)),
      target: this.#target.label(),
      query: this.#query,
      saved: readSearches().map((s) => ({ name: s.name, selected: s.name === this.#saved })),
      hasSaved: this.#saved !== "",
      facets,
      chips: facets.flatMap((f) => f.values.filter((v) => v.checked)),
      columns: (["name", "type", "tier", "source", "trait", "range"] as SortKey[]).map((key) => ({
        key, label: t(`Column.${key}`), arrow: this.#query.sort.key === key ? (this.#query.sort.ascending ? "▲" : "▼") : "",
      })),
      rows: rows.slice(this.#page * PAGE, (this.#page + 1) * PAGE).map((item) => ({
        uuid: item.uuid, name: item.name, img: item.img, tier: item.tier, source: item.source,
        type: this.#label("type", item.type),
        trait: item.trait && this.#label("trait", item.trait),
        range: item.range && this.#label("range", item.range),
        selected: this.#selected.has(item.uuid), stocked: stocked.has(item.uuid),
      })),
      total: rows.length,
      matching: rows.filter((i) => !stocked.has(i.uuid)).length,
      selectedCount: this.#selected.size,
      page: this.#page + 1,
      pages,
    };
  }

  #label(facet: FacetKey, value: string): string {
    return facet === "source" || facet === "tier" ? value : facetLabel(facet, value);
  }

  override async _onRender(context: object, options: object): Promise<void> {
    await super._onRender(context, options);
    if (this.element.dataset["bound"]) return;
    this.element.dataset["bound"] = "true";
    // "toggle" does not bubble, hence the capture phase.
    this.element.addEventListener("toggle", (event) => {
      const group = event.target as HTMLDetailsElement;
      const key = group.dataset["group"];
      if (!key) return;
      if (group.open) this.#open.add(key);
      else this.#open.delete(key);
    }, true);
    this.element.addEventListener("input", (event) => {
      const field = event.target as HTMLInputElement;
      if (field.name !== "text") return;
      clearTimeout(this.#timer);
      this.#timer = setTimeout(() => { this.#query.text = field.value; this.#changed(); }, 150);
    });
    this.element.addEventListener("change", (event) => this.#onChange(event.target as HTMLInputElement));
    this.element.addEventListener("dragstart", (event) => {
      const uuid = (event.target as HTMLElement).closest<HTMLElement>("tr[data-uuid]")?.dataset["uuid"];
      if (uuid) event.dataTransfer?.setData("text/plain", JSON.stringify({ type: "Item", uuid }));
    });
  }

  #changed(): void {
    this.#page = 0;
    void this.render({ parts: ["facets", "results"] });
  }

  #onChange(field: HTMLInputElement): void {
    const { facet, select } = field.dataset;
    if (facet) {
      const key = facet as FacetKey;
      const rest = (this.#query.facets[key] ?? []).filter((v) => v !== field.value);
      this.#query.facets[key] = field.checked ? [...rest, field.value] : rest;
      this.#changed();
    } else if (select !== undefined) {
      if (field.checked) this.#selected.add(select);
      else this.#selected.delete(select);
      void this.render({ parts: ["results"] });
    } else if (field.name === "includeUntiered" || field.name === "hideStocked") {
      this.#query[field.name] = field.checked;
      this.#changed();
    } else if (field.name === "saved") {
      const found = readSearches().find((s) => s.name === field.value);
      this.#saved = found?.name ?? "";
      this.#query = found ? structuredClone(found.query) : emptyQuery();
      this.#page = 0;
      void this.render();
    }
  }

  async #add(items: readonly CatalogItem[]): Promise<void> {
    const stocked = this.#target.stocked();
    const fresh = items.filter((i) => !stocked.has(i.uuid));
    if (!fresh.length) return ui.notifications.warn(t("Picker.nothingNew"));
    if (fresh.length > 10) {
      const byType = new Map<string, number>();
      for (const i of fresh) byType.set(i.type, (byType.get(i.type) ?? 0) + 1);
      const summary = [...byType].map(([type, n]) => `<li>${n} × ${this.#label("type", type)}</li>`).join("");
      const sure = await DialogV2.confirm({
        window: { title: "DHSHEI.Picker.preview" },
        content: `<p>${fresh.length} ${t("Picker.willAdd")} ${foundry.utils.escapeHTML(this.#target.label())}. ${items.length - fresh.length} ${t("Picker.skipped")}</p><ul>${summary}</ul>`,
      });
      if (!sure) return;
    }
    const added = await this.#target.add(fresh);
    this.#selected.clear();
    ui.notifications.info(`${added} ${t("Picker.added")}`);
    await this.render({ parts: ["facets", "results"] });
  }

  static chip(this: ItemPicker, _e: Event, el: HTMLElement): void {
    const key = el.dataset["key"] as FacetKey;
    this.#query.facets[key] = (this.#query.facets[key] ?? []).filter((v) => v !== el.dataset["value"]);
    this.#changed();
  }
  static clearFilters(this: ItemPicker): void {
    this.#query = emptyQuery();
    this.#saved = "";
    this.#page = 0;
    void this.render();
  }
  static sort(this: ItemPicker, _e: Event, el: HTMLElement): void {
    const key = el.dataset["key"] as SortKey;
    this.#query.sort = { key, ascending: this.#query.sort.key === key ? !this.#query.sort.ascending : true };
    this.#changed();
  }
  static page(this: ItemPicker, _e: Event, el: HTMLElement): void {
    this.#page = Math.max(0, this.#page + Number(el.dataset["step"]));
    void this.render({ parts: ["results"] });
  }
  static selectAll(this: ItemPicker): void {
    for (const item of this.#rows) this.#selected.add(item.uuid);
    void this.render({ parts: ["results"] });
  }
  static selectNone(this: ItemPicker): void {
    this.#selected.clear();
    void this.render({ parts: ["results"] });
  }
  static async addOne(this: ItemPicker, _e: Event, el: HTMLElement): Promise<void> {
    await this.#add(this.#items.filter((i) => i.uuid === el.dataset["uuid"]));
  }
  static async addSelected(this: ItemPicker): Promise<void> {
    await this.#add(this.#items.filter((i) => this.#selected.has(i.uuid)));
  }
  static async addAll(this: ItemPicker): Promise<void> {
    await this.#add(this.#rows);
  }
  static async save(this: ItemPicker): Promise<void> {
    const name = await DialogV2.prompt({
      window: { title: "DHSHEI.Picker.save" },
      content: `<input type="text" name="name" value="${foundry.utils.escapeHTML(this.#saved)}" autofocus>`,
      ok: { callback: (_e: Event, button: HTMLButtonElement) => (button.form?.elements.namedItem("name") as HTMLInputElement).value.trim() },
    });
    if (typeof name !== "string" || !name) return;
    const rest = readSearches().filter((s) => s.name !== name);
    await game.settings.set(MODULE_ID, SEARCHES_SETTING, [...rest, { name, query: this.#query }]);
    this.#saved = name;
    await this.render();
  }
  static async forget(this: ItemPicker): Promise<void> {
    await game.settings.set(MODULE_ID, SEARCHES_SETTING, readSearches().filter((s) => s.name !== this.#saved));
    this.#saved = "";
    await this.render();
  }
  static async reload(this: ItemPicker): Promise<void> {
    clearCatalog();
    await this.render();
  }
}
