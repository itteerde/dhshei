import { denominationLabel, enabledDenominations, holders, inventory, isInventoryItem } from "../adapters/daggerheart";
import { MODULE_ID, t, template } from "../constants";
import { DENOMINATIONS, EMPTY, isAmount, total, type Denomination } from "../domain/money";
import { submit } from "../net/requests";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export interface TransferPreset { from?: string | null; to?: string | null; itemUuid?: string }

export class TransferApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-transfer`,
    classes: [MODULE_ID],
    window: { title: "DHSHEI.Transfer.title", resizable: true },
    position: { width: 480, height: 600 },
    actions: { send: TransferApp.send, drop: TransferApp.drop },
  };
  static PARTS = { body: { template: template("transfer"), scrollable: [".dhshei-items"] } };

  #from: string | null = null;
  #to: string | null = null;
  #lines = new Map<string, number>();
  #granted = new Map<string, string>();
  #gold: Record<Denomination, number> = { ...EMPTY };
  #busy = false;

  static async open(preset: TransferPreset = {}): Promise<void> {
    const app = new TransferApp();
    const own = holders().filter((a) => a.isOwner);
    app.#from = preset.from !== undefined ? preset.from : game.user.isGM ? null : (own.find((a) => a.uuid !== preset.to)?.uuid ?? null);
    app.#to = preset.to !== undefined ? preset.to : (own.find((a) => a.uuid !== app.#from)?.uuid ?? null);
    await app.render({ force: true });
    if (preset.itemUuid) await app.#addGranted(preset.itemUuid);
  }

  async #addGranted(uuid: string): Promise<void> {
    const item = (await fromUuid(uuid)) as FoundryItem | null;
    if (!item || item.documentName !== "Item" || !isInventoryItem(item)) return ui.notifications.warn(t("Transfer.notInventory"));
    this.#granted.set(uuid, item.name);
    this.#lines.set(uuid, (this.#lines.get(uuid) ?? 0) + 1);
    await this.render();
  }

  override async _prepareContext(options: object) {
    const choices = holders().filter((a) => a.isOwner);
    const list = (selected: string | null, none: string) => [
      ...(game.user.isGM ? [{ uuid: "", name: t(none), selected: selected === null }] : []),
      ...choices.map((a) => ({ uuid: a.uuid, name: a.name, selected: a.uuid === selected })),
    ];
    const source = choices.find((a) => a.uuid === this.#from);
    const items = source
      ? inventory(source).map((i) => ({ id: i.id, name: i.name, have: i.system.quantity ?? 1, take: this.#lines.get(i.id) ?? 0 }))
      : [...this.#granted].map(([id, name]) => ({ id, name, have: null, take: this.#lines.get(id) ?? 0 }));
    return {
      ...(await super._prepareContext(options)),
      from: list(this.#from, "Transfer.reward"),
      to: list(this.#to, "Transfer.discard"),
      items,
      granting: this.#from === null,
      gold: enabledDenominations().reverse().map((d) => ({ key: d, label: denominationLabel(d), value: this.#gold[d] })),
    };
  }

  override async _onRender(context: object, options: object): Promise<void> {
    await super._onRender(context, options);
    for (const field of this.element.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-field]")) {
      field.addEventListener("change", () => this.#onChange(field));
    }
    const zone = this.element.querySelector<HTMLElement>(".dhshei-drop");
    zone?.addEventListener("dragover", (event) => event.preventDefault());
    zone?.addEventListener("drop", (event) => {
      event.preventDefault();
      const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
      if (data["type"] === "Item" && typeof data["uuid"] === "string") void this.#addGranted(data["uuid"]);
    });
  }

  #onChange(field: HTMLInputElement | HTMLSelectElement): void {
    const { field: kind, key = "" } = field.dataset;
    const number = Math.max(0, Math.trunc(Number(field.value)) || 0);
    if (kind === "from") {
      this.#from = field.value || null;
      this.#lines.clear();
      this.#granted.clear();
      void this.render();
    } else if (kind === "to") this.#to = field.value || null;
    else if (kind === "line") this.#lines.set(key, number);
    else if (kind === "gold" && (DENOMINATIONS as readonly string[]).includes(key)) this.#gold[key as Denomination] = number;
  }

  static async drop(this: TransferApp, _event: Event, target: HTMLElement): Promise<void> {
    const key = target.dataset["key"] ?? "";
    this.#granted.delete(key);
    this.#lines.delete(key);
    await this.render();
  }

  static async send(this: TransferApp): Promise<void> {
    if (this.#busy) return;
    const coins = total(this.#gold);
    const lines = [...this.#lines].filter(([, q]) => q > 0).map(([id, quantity]) => ({ id, quantity }));
    if (!isAmount(coins) || (coins === 0 && lines.length === 0)) return ui.notifications.warn(t("Result.empty"));
    this.#busy = true;
    try {
      await submit({ id: foundry.utils.randomID(), from: this.#from, to: this.#to, lines, coins });
      await this.close();
    } finally {
      this.#busy = false;
    }
  }
}
