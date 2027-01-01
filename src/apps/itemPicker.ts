/*
 * Search window over all items, and the place to maintain base prices.
 * It knows its target only through PickerTarget, so shops, rewards or anything else can use it.
 */
import { clearCatalog, loadCatalog } from "../adapters/catalog";
import { readPriceData, writePriceData, readPriceBook, readTagData, writeTagData, visibleTags } from "../adapters/priceStore";
import { SEARCHES_SETTING } from "../adapters/shopStore";
import { MODULE_ID, t, template } from "../constants";
import { basePrice, withOverrides } from "../domain/pricing";
import type { CatalogItem, FacetKey, Query, SortKey } from "../domain/search";
import { addTags, removeTags } from "../domain/tags";
import { Browser } from "./browser";
import { fromInput, unitLabel, toInput } from "./money";
import { exportPrices, importPrices } from "./priceFile";
import { readTierData, readTierResolver, rebuildTableTiers, writeTierData } from "../adapters/tierStore";
import { hasOwnTier, withOwnTier } from "../domain/tiers";
import { restoreTyping, saveTyping, type TypingState } from "./keepTyping";
import { editTableTiers } from "./tierDialog";
import { manageTags } from "./tagDialog";

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;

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
    position: { width: 960, height: 680 },
    actions: {
      chip: ItemPicker.chip, clearFilters: ItemPicker.clearFilters, sort: ItemPicker.sort, page: ItemPicker.page,
      selectAll: ItemPicker.selectAll, selectNone: ItemPicker.selectNone, addOne: ItemPicker.addOne,
      addSelected: ItemPicker.addSelected, addAll: ItemPicker.addAll,
      save: ItemPicker.save, forget: ItemPicker.forget, reload: ItemPicker.reload,
      setPrice: ItemPicker.setPrice, clearPrice: ItemPicker.clearPrice, exportPrices: ItemPicker.exportPrices, importPrices: ItemPicker.importPrices,
      addTag: ItemPicker.addTag, removeTag: ItemPicker.removeTag, manageTags: ItemPicker.manageTags, setTier: ItemPicker.setTier, tableTiers: ItemPicker.tableTiers,
    },
  };
  static PARTS = {
    search: { template: template("picker-search") },
    facets: { template: template("picker-facets"), scrollable: [""] },
    results: { template: template("picker-results"), scrollable: [".dhshei-scroll"] },
  };

  static #instance: ItemPicker | null = null;

  #target: PickerTarget | null = null;
  #browser = new Browser(100);
  #selected = new Set<string>();
  #editing = false;
  #saved = "";
  #tagText = "";
  #items: CatalogItem[] = [];
  #rows: CatalogItem[] = [];
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** One window; opening it again points it at the new target. Without a target it edits prices. */
  static async open(target: PickerTarget | null): Promise<void> {
    const app = (ItemPicker.#instance ??= new ItemPicker());
    app.#target = target;
    if (!target) app.#editing = true;
    await app.render({ force: true });
  }

  static retarget(target: PickerTarget): void {
    const app = ItemPicker.#instance;
    if (!app?.rendered || !app.#target) return;
    app.#target = target;
    void app.render();
  }

  static refresh(): void {
    const app = ItemPicker.#instance;
    if (app?.rendered) void app.render();
  }

  static dismiss(): void {
    const app = ItemPicker.#instance;
    if (app?.rendered && app.#target) void app.close();
  }

  override async _prepareContext(options: object) {
    const book = readPriceBook();
    const tagsOf = visibleTags();
    const tierOf = readTierResolver();
    this.#items = (await loadCatalog()).map((raw) => {
      const item = { ...raw, tier: tierOf(raw) };
      const { price, source } = basePrice(item, book);
      return { ...item, price, priceSource: source, tags: tagsOf(item) };
    });
    const stocked = this.#target?.stocked() ?? new Set<string>();
    const view = this.#browser.view(this.#items, stocked);
    this.#rows = view.all;
    const editing = this.#editing;
    const sort = this.#browser.query.sort;
    const columns: SortKey[] = ["name", "type", "tier", "source", "trait", "range", ...(editing ? (["price"] as SortKey[]) : [])];

    return {
      ...(await super._prepareContext(options)),
      ...view,
      target: this.#target?.label() ?? "",
      editing,
      unit: unitLabel(),
      tagText: this.#tagText,
      knownTags: readTagData().defs.map((d) => d.name).sort((a, b) => a.localeCompare(b)),
      saved: readSearches().map((s) => ({ name: s.name, selected: s.name === this.#saved })),
      hasSaved: this.#saved !== "",
      columns: columns.map((key) => ({ key, label: t(`Column.${key}`), arrow: sort.key === key ? (sort.ascending ? "▲" : "▼") : "" })),
      rows: view.shown.map((item) => ({
        uuid: item.uuid, name: item.name, img: item.img, tier: item.tier, source: item.source,
        type: this.#browser.label("type", item.type),
        trait: item.trait && this.#browser.label("trait", item.trait),
        range: item.range && this.#browser.label("range", item.range),
        price: item.priceSource === "override" ? toInput(item.price ?? null) : "",
        fallback: toInput(item.price ?? null) || "—",
        tags: item.tags ?? [],
        priceSource: item.priceSource ? t(`Price.source.${item.priceSource}`) : t("Price.source.none"),
        selected: this.#selected.has(item.uuid), stocked: stocked.has(item.uuid),
      })),
      matching: view.all.filter((i) => !stocked.has(i.uuid)).length,
      selectedCount: this.#selected.size,
    };
  }

  override async _onRender(context: object, options: object): Promise<void> {
    await super._onRender(context, options);
    if (this.element.dataset["bound"]) return;
    this.element.dataset["bound"] = "true";
    this.#browser.watch(this.element);
    this.element.addEventListener("input", (event) => {
      const field = event.target as HTMLInputElement;
      if (field.name === "tag") this.#tagText = field.value;
      if (field.name !== "text") return;
      clearTimeout(this.#timer);
      this.#timer = setTimeout(() => { this.#browser.query.text = field.value; this.#browser.page = 0; this.#changed(); }, 150);
    });
    this.element.addEventListener("change", (event) => void this.#onChange(event.target as HTMLInputElement));
    this.element.addEventListener("dragstart", (event) => {
      const uuid = (event.target as HTMLElement).closest<HTMLElement>("tr[data-uuid]")?.dataset["uuid"];
      if (uuid) event.dataTransfer?.setData("text/plain", JSON.stringify({ type: "Item", uuid }));
    });
  }

  #changed(): void {
    void this.render({ parts: ["facets", "results"] });
  }

  override _preSyncPartState(partId: string, next: HTMLElement, prior: HTMLElement, state: TypingState): void {
    super._preSyncPartState(partId, next, prior, state);
    saveTyping(prior, state);
  }
  override _syncPartState(partId: string, next: HTMLElement, prior: HTMLElement, state: TypingState): void {
    super._syncPartState(partId, next, prior, state);
    restoreTyping(next, state);
  }

  async #onChange(field: HTMLInputElement): Promise<void> {
    const { select, price } = field.dataset;
    if (this.#browser.change(field)) this.#changed();
    else if (select !== undefined) {
      if (field.checked) this.#selected.add(select);
      else this.#selected.delete(select);
      await this.render({ parts: ["results"] });
    } else if (price !== undefined) {
      await this.#price(this.#items.filter((i) => i.uuid === price), fromInput(field.value));
    } else if (field.name === "editing") {
      this.#editing = field.checked;
      // Price filters would be invisible outside price mode.
      if (!field.checked) Object.assign(this.#browser.query, { priceMin: null, priceMax: null, missingPrice: false, untagged: false });
      await this.render();
    } else if (field.name === "saved") {
      const found = readSearches().find((s) => s.name === field.value);
      this.#saved = found?.name ?? "";
      this.#browser.load(found?.query ?? {});
      await this.render();
    }
  }

  async #price(items: readonly CatalogItem[], price: number | null): Promise<void> {
    await writePriceData(withOverrides(readPriceData(), items, price));
  }

  async #add(items: readonly CatalogItem[]): Promise<void> {
    const target = this.#target;
    if (!target) return;
    const stocked = target.stocked();
    const fresh = items.filter((i) => !stocked.has(i.uuid));
    if (!fresh.length) return ui.notifications.warn(t("Picker.nothingNew"));
    if (fresh.length > 10) {
      const byType = new Map<string, number>();
      for (const i of fresh) byType.set(i.type, (byType.get(i.type) ?? 0) + 1);
      const summary = [...byType].map(([type, n]) => `<li>${n} × ${this.#browser.label("type", type)}</li>`).join("");
      const sure = await DialogV2.confirm({
        window: { title: "DHSHEI.Picker.preview" },
        content: `<p>${fresh.length} ${t("Picker.willAdd")} ${foundry.utils.escapeHTML(target.label())}. ${items.length - fresh.length} ${t("Picker.skipped")}</p><ul>${summary}</ul>`,
      });
      if (!sure) return;
    }
    const added = await target.add(fresh);
    this.#selected.clear();
    ui.notifications.info(`${added} ${t("Picker.added")}`);
    this.#changed();
  }

  #selection(): CatalogItem[] {
    return this.#items.filter((i) => this.#selected.has(i.uuid));
  }

  static chip(this: ItemPicker, _e: Event, el: HTMLElement): void {
    this.#browser.drop(el.dataset["key"] as FacetKey, el.dataset["value"] ?? "");
    this.#changed();
  }
  static clearFilters(this: ItemPicker): void {
    this.#browser.load({});
    this.#saved = "";
    void this.render();
  }
  static sort(this: ItemPicker, _e: Event, el: HTMLElement): void {
    this.#browser.sort(el.dataset["key"] as SortKey);
    this.#changed();
  }
  static page(this: ItemPicker, _e: Event, el: HTMLElement): void {
    this.#browser.page += Number(el.dataset["step"]);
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
    await this.#add(this.#selection());
  }
  static async addAll(this: ItemPicker): Promise<void> {
    await this.#add(this.#rows);
  }
  static async setPrice(this: ItemPicker): Promise<void> {
    const price = fromInput(this.element.querySelector<HTMLInputElement>("[name=bulkPrice]")?.value ?? "");
    if (!this.#selected.size) return ui.notifications.warn(t("Shop.selectFirst"));
    if (price === null) return ui.notifications.warn(t("Shop.enterValue"));
    await this.#price(this.#selection(), price);
  }
  static async clearPrice(this: ItemPicker): Promise<void> {
    if (!this.#selected.size) return ui.notifications.warn(t("Shop.selectFirst"));
    await this.#price(this.#selection(), null);
  }
  static exportPrices(this: ItemPicker): void {
    exportPrices(this.element.ownerDocument);
  }
  static async importPrices(): Promise<void> {
    await importPrices();
  }
  async #tag(change: typeof addTags): Promise<void> {
    const names = this.#tagText.split(",").map((n) => n.trim()).filter(Boolean);
    if (!this.#selected.size) return ui.notifications.warn(t("Shop.selectFirst"));
    if (!names.length) return ui.notifications.warn(t("Tag.enter"));
    await writeTagData(change(readTagData(), this.#selection(), names));
  }
  static async addTag(this: ItemPicker): Promise<void> {
    await this.#tag(addTags);
  }
  static async removeTag(this: ItemPicker): Promise<void> {
    await this.#tag(removeTags);
  }
  static async manageTags(): Promise<void> {
    await manageTags();
  }
  static async setTier(this: ItemPicker): Promise<void> {
    const value = this.element.querySelector<HTMLSelectElement>("[name=ownTier]")?.value ?? "";
    const chosen = this.#selection().filter((i) => !hasOwnTier(i.type));
    if (!chosen.length) return ui.notifications.warn(t("Tier.select"));
    await writeTierData(withOwnTier(readTierData(), chosen, value === "" ? null : Number(value)));
  }
  static async tableTiers(): Promise<void> {
    await editTableTiers();
  }
  static async save(this: ItemPicker): Promise<void> {
    const name = await DialogV2.prompt({
      window: { title: "DHSHEI.Picker.save" },
      content: `<input type="text" name="name" value="${foundry.utils.escapeHTML(this.#saved)}" autofocus>`,
      ok: { callback: (_e: Event, button: HTMLButtonElement) => (button.form?.elements.namedItem("name") as HTMLInputElement).value.trim() },
    });
    if (typeof name !== "string" || !name) return;
    const rest = readSearches().filter((s) => s.name !== name);
    await game.settings.set(MODULE_ID, SEARCHES_SETTING, [...rest, { name, query: this.#browser.query }]);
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
    await rebuildTableTiers();
    await this.render();
  }
}
