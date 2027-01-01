import { facetLabel, loadCatalog } from "../adapters/catalog";
import { createShop, getShop, listShops, readDefaults, readFunds, readStock, removeEntries, writeEntries, writeFunds } from "../adapters/shopStore";
import { stockPricer } from "../adapters/priceStore";
import { DEFAULT_FUNDS, MODULE_ID, t, template } from "../constants";
import type { CatalogItem } from "../domain/search";
import { bulkEdit, matchesShopText, newEntries, priceOf, type BulkOperation, type Stock } from "../domain/shop";
import { askName } from "./askName";
import { openTableDialog } from "./openTable";
import { randomPrice } from "../domain/pricing";
import { askRanges } from "./randomizeDialog";
import { restoreTyping, saveTyping, type TypingState } from "./keepTyping";
import { editDefaults } from "./defaultsDialog";
import { ItemPicker, type PickerTarget } from "./itemPicker";
import { fromInput, gold, unitLabel, priceStep, toInput } from "./money";

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;
const PAGE = 100;

export class ShopApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-shops`,
    classes: [MODULE_ID, "dhshei-shops"],
    window: { title: "DHSHEI.Shop.title", resizable: true },
    position: { width: 860, height: 620 },
    actions: {
      choose: ShopApp.choose, create: ShopApp.create, rename: ShopApp.rename, duplicate: ShopApp.duplicate, destroy: ShopApp.destroy,
      addItems: ShopApp.addItems, defaults: ShopApp.defaults, selectAll: ShopApp.selectAll, selectNone: ShopApp.selectNone,
      table: ShopApp.table, randomize: ShopApp.randomize, bulk: ShopApp.bulk, remove: ShopApp.remove, page: ShopApp.page,
    },
  };
  static PARTS = {
    list: { template: template("shop-list"), scrollable: [""] },
    tools: { template: template("shop-tools") },
    stock: { template: template("shop-stock"), scrollable: [".dhshei-scroll"] },
  };

  static #instance: ShopApp | null = null;

  #shopId = "";
  #text = "";
  #selected = new Set<string>();
  #page = 0;

  static async open(): Promise<void> {
    await (ShopApp.#instance ??= new ShopApp()).render({ force: true });
  }

  /** Called when any shop changes, including from another client. */
  static refresh(): void {
    const app = ShopApp.#instance;
    if (!app?.rendered) return;
    if (app.#shopId && !getShop(app.#shopId)) ItemPicker.dismiss();
    void app.render();
    ItemPicker.refresh();
  }

  #target(): PickerTarget {
    const id = this.#shopId;
    const shop = () => {
      const found = getShop(id);
      if (!found) throw new Error(`Shop ${id} no longer exists`);
      return found;
    };
    return {
      label: () => shop().name,
      stocked: () => new Set(Object.values(readStock(shop())).map((e) => e.uuid)),
      add: async (items: readonly CatalogItem[]) => {
        const added = newEntries(readStock(shop()), items, readDefaults(), () => foundry.utils.randomID());
        await writeEntries(shop(), added);
        return Object.keys(added).length;
      },
    };
  }

  /** The filtered entries, sorted by name: what "select all" selects. */
  #visible(stock: Stock) {
    return Object.entries(stock).filter(([, e]) => matchesShopText(e, this.#text)).sort((a, b) => a[1].name.localeCompare(b[1].name));
  }

  override async _prepareContext(options: object) {
    const shops = listShops();
    if (!shops.some((s) => s.id === this.#shopId)) this.#shopId = shops[0]?.id ?? "";
    const shop = getShop(this.#shopId);
    const stock = shop ? readStock(shop) : {};
    for (const id of this.#selected) if (!stock[id]) this.#selected.delete(id);
    const visible = this.#visible(stock);
    const pages = Math.max(1, Math.ceil(visible.length / PAGE));
    this.#page = Math.min(this.#page, pages - 1);
    const base = stockPricer();
    return {
      ...(await super._prepareContext(options)),
      shops: shops.map((s) => ({ id: s.id, name: s.name, active: s.id === this.#shopId })),
      shop: shop && { name: shop.name },
      funds: shop ? toInput(readFunds(shop)) : "",
      fundsDisplay: shop && readFunds(shop) !== null ? gold(readFunds(shop)) : "",
      unlimitedFunds: !!shop && readFunds(shop) === null,
      text: this.#text,
      unit: unitLabel(),
      step: 1,
      rows: visible.slice(this.#page * PAGE, (this.#page + 1) * PAGE).map(([id, e]) => ({
        id, name: e.name, img: e.img, type: facetLabel("type", e.type), tier: e.tier,
        quantity: e.quantity ?? "", price: toInput(e.price), fallback: toInput(base(e)) || "—", display: gold(priceOf(e, base)),
        selected: this.#selected.has(id),
      })),
      total: Object.keys(stock).length,
      shown: visible.length,
      selectedCount: this.#selected.size,
      page: this.#page + 1,
      pages,
    };
  }

  override async _onRender(context: object, options: object): Promise<void> {
    await super._onRender(context, options);
    if (this.element.dataset["bound"]) return;
    this.element.dataset["bound"] = "true";
    this.element.addEventListener("input", (event) => {
      const field = event.target as HTMLInputElement;
      if (field.name !== "filter") return;
      this.#text = field.value;
      this.#page = 0;
      void this.render({ parts: ["stock"] });
    });
    this.element.addEventListener("change", (event) => void this.#onChange(event.target as HTMLInputElement));
    this.element.addEventListener("dragover", (event) => event.preventDefault());
    this.element.addEventListener("drop", (event) => void this.#onDrop(event));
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
    const { select, quantity, price } = field.dataset;
    if (field.name === "funds" || field.name === "unlimitedFunds") {
      const shop = getShop(this.#shopId);
      if (!shop) return;
      if (field.name === "unlimitedFunds") await writeFunds(shop, field.checked ? null : DEFAULT_FUNDS);
      else await writeFunds(shop, fromInput(field.value) ?? 0);
    } else if (select !== undefined) {
      if (field.checked) this.#selected.add(select);
      else this.#selected.delete(select);
      await this.render({ parts: ["stock"] });
    } else if (quantity !== undefined) {
      const value = field.value.trim() === "" ? null : Math.max(0, Math.trunc(Number(field.value) || 0));
      await this.#edit([quantity], { kind: "quantity", value });
    } else if (price !== undefined) {
      await this.#edit([price], { kind: "price", value: fromInput(field.value) });
    }
  }

  async #edit(ids: Iterable<string>, operation: BulkOperation): Promise<void> {
    const shop = getShop(this.#shopId);
    if (shop) await writeEntries(shop, bulkEdit(readStock(shop), ids, operation, stockPricer()));
  }

  /** Single items dragged from the search window, the sidebar or a compendium. */
  async #onDrop(event: DragEvent): Promise<void> {
    event.preventDefault();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (!this.#shopId || data["type"] !== "Item" || typeof data["uuid"] !== "string") return;
    const item = (await loadCatalog()).find((i) => i.uuid === data["uuid"]);
    if (!item) return ui.notifications.warn(t("Transfer.notInventory"));
    await this.#target().add([item]);
  }

  #switchTo(id: string): void {
    this.#shopId = id;
    this.#selected.clear();
    this.#page = 0;
    this.#text = "";
    void this.render();
    if (id) ItemPicker.retarget(this.#target());
  }

  static choose(this: ShopApp, _e: Event, el: HTMLElement): void {
    this.#switchTo(el.dataset["id"] ?? "");
  }
  static async create(this: ShopApp): Promise<void> {
    const name = await askName("DHSHEI.Shop.create", "");
    if (name) this.#switchTo(await createShop(name));
  }
  static async rename(this: ShopApp): Promise<void> {
    const shop = getShop(this.#shopId);
    const name = shop && (await askName("DHSHEI.Shop.rename", shop.name));
    if (name) await shop.update({ name });
  }
  static async duplicate(this: ShopApp): Promise<void> {
    const shop = getShop(this.#shopId);
    const name = shop && (await askName("DHSHEI.Shop.duplicate", `${shop.name} (2)`));
    if (name) this.#switchTo(await createShop(name, readStock(shop)));
  }
  static async destroy(this: ShopApp): Promise<void> {
    const shop = getShop(this.#shopId);
    if (!shop) return;
    const sure = await DialogV2.confirm({
      window: { title: "DHSHEI.Shop.delete" },
      content: `<p>${t("Shop.confirmDelete")} <strong>${foundry.utils.escapeHTML(shop.name)}</strong></p>`,
    });
    if (sure) await shop.delete();
  }
  static async table(this: ShopApp): Promise<void> {
    if (this.#shopId) await openTableDialog(this.#shopId);
  }
  /** New shop prices for the selected rows, or for everything. Untiered entries have no range. */
  static async randomize(this: ShopApp): Promise<void> {
    const shop = getShop(this.#shopId);
    if (!shop) return;
    const stock = readStock(shop);
    const ids = this.#selected.size ? [...this.#selected] : Object.keys(stock);
    const tiered = ids.filter((id) => stock[id] && stock[id].tier !== null);
    const ranges = await askRanges(tiered.length);
    if (!ranges) return;
    const changed = Object.fromEntries(tiered.flatMap((id) => {
      const range = ranges[stock[id]!.tier!];
      return range ? [[id, { ...stock[id]!, price: randomPrice(range, Math.random, priceStep()) }]] : [];
    }));
    await writeEntries(shop, changed);
    ui.notifications.info(`${Object.keys(changed).length} ${t("Random.done")} ${ids.length - Object.keys(changed).length} ${t("Random.skipped")}`);
  }
  static async addItems(this: ShopApp): Promise<void> {
    if (this.#shopId) await ItemPicker.open(this.#target());
  }
  static async defaults(this: ShopApp): Promise<void> {
    if (await editDefaults()) {
      await this.render();
      ItemPicker.refresh();
    }
  }
  static selectAll(this: ShopApp): void {
    const shop = getShop(this.#shopId);
    if (shop) for (const [id] of this.#visible(readStock(shop))) this.#selected.add(id);
    void this.render({ parts: ["stock"] });
  }
  static selectNone(this: ShopApp): void {
    this.#selected.clear();
    void this.render({ parts: ["stock"] });
  }
  static async bulk(this: ShopApp, _e: Event, el: HTMLElement): Promise<void> {
    if (!this.#selected.size) return ui.notifications.warn(t("Shop.selectFirst"));
    const raw = this.element.querySelector<HTMLInputElement>("[name=bulk]")?.value ?? "";
    const number = Number(raw.replace(",", "."));
    const valid = raw.trim() !== "" && Number.isFinite(number) && number >= 0;
    const kind = el.dataset["kind"];
    let operation: BulkOperation;
    if (kind === "unlimited") operation = { kind: "quantity", value: null };
    else if (kind === "reset") operation = { kind: "price", value: null };
    else if (!valid) return ui.notifications.warn(t("Shop.enterValue"));
    else if (kind === "quantity") operation = { kind: "quantity", value: Math.trunc(number) };
    else if (kind === "price") operation = { kind: "price", value: fromInput(raw) };
    else operation = { kind: "factor", value: number, step: priceStep() };
    await this.#edit(this.#selected, operation);
  }
  static async remove(this: ShopApp): Promise<void> {
    const shop = getShop(this.#shopId);
    if (!shop || !this.#selected.size) return;
    const sure = await DialogV2.confirm({
      window: { title: "DHSHEI.Shop.remove" },
      content: `<p>${t("Shop.confirmRemove")} ${this.#selected.size}</p>`,
    });
    if (sure) await removeEntries(shop, this.#selected);
  }
  static page(this: ShopApp, _e: Event, el: HTMLElement): void {
    this.#page = Math.max(0, this.#page + Number(el.dataset["step"]));
    void this.render({ parts: ["stock"] });
  }
}
