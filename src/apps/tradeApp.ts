import { denominationLabel, enabledDenominations, holders, inventory, isHolder, readPurse } from "../adapters/daggerheart";
import { getShop, readFunds, readPayers, readStock } from "../adapters/shopStore";
import { MODULE_ID, PAYERS_SETTING, t, template } from "../constants";
import { matchesShopText } from "../domain/shop";
import { DENOMINATIONS, EMPTY, total, type Purse } from "../domain/money";
import { openQuote, paidSum, price, totals, type Session, type Side } from "../domain/trade";
import { split } from "../domain/transfer";
import { send } from "../net/trade";
import { closeSession, readSession } from "../services/tradeService";
import { fromInput, handfulLabel, priceStep, toInput } from "./money";

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;
const SHELF_LIMIT = 100;

const gold = (coins: number | null): string => {
  if (coins === null) return "—";
  const units = enabledDenominations();
  const purse = split(Math.abs(coins), units);
  const text = units.reverse().filter((d) => purse[d]).map((d) => `${purse[d]} ${denominationLabel(d)}`).join(", ");
  return `${coins < 0 ? "−" : ""}${text || `0 ${handfulLabel()}`}`;
};
/** A net amount in words: who pays whom. */
const net = (coins: number): string =>
  coins === 0 ? t("Trade.even") : `${t(coins > 0 ? "Trade.groupPays" : "Trade.merchantPays")} ${gold(Math.abs(coins))}`;

const participantActors = (session: Session): FoundryActor[] =>
  session.participants.flatMap((p) => game.actors.get(p.uuid.replace("Actor.", "")) ?? []);

const payerActors = (): FoundryActor[] => readPayers().flatMap((uuid) => game.actors.get(uuid.replace("Actor.", "")) ?? []);
const savePayers = (uuids: string[]) => game.settings.set(MODULE_ID, PAYERS_SETTING, [...new Set(uuids)]);

export class TradeApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-trade`,
    classes: [MODULE_ID, "dhshei-trade"],
    window: { title: "DHSHEI.Trade.title", resizable: true },
    position: { width: 980, height: 680 },
    actions: {
      add: TradeApp.add, remove: TradeApp.remove, quote: TradeApp.quote, accept: TradeApp.accept,
      cancel: TradeApp.cancel, finish: TradeApp.finish, pay: TradeApp.pay, distribute: TradeApp.distribute,
    },
  };
  static PARTS = {
    head: { template: template("trade-head") },
    browse: { template: template("trade-browse"), scrollable: [".dhshei-shelf", ".dhshei-inventory"] },
    cart: { template: template("trade-cart"), scrollable: [".dhshei-scroll"] },
    settle: { template: template("trade-settle"), scrollable: [""] },
  };

  static #instance: TradeApp | null = null;
  static #shownSession = "";

  #text = "";
  #buyer = "";
  #seller = "";
  /** Typed but unsent amounts, so another player's update does not wipe them. */
  #drafts = new Map<string, string>();

  clearDrafts(): void {
    this.#drafts.clear();
  }

  static mayJoin(session: Session): boolean {
    return game.user.isGM || participantActors(session).some((a) => a.isOwner) || payerActors().some((a) => a.isOwner);
  }

  static async open(): Promise<void> {
    const session = readSession();
    if (!session || !TradeApp.mayJoin(session)) return ui.notifications.info(t("Trade.none"));
    TradeApp.#shownSession = session.id;
    TradeApp.#instance?.clearDrafts();
    await (TradeApp.#instance ??= new TradeApp()).render({ force: true });
  }

  /** Called on every client when the table, a shop or an inventory changes. */
  static refresh(): void {
    const session = readSession();
    const app = TradeApp.#instance;
    if (!session || !TradeApp.mayJoin(session)) {
      if (app?.rendered) void app.close();
    } else if (session.id !== TradeApp.#shownSession) void TradeApp.open();
    else if (app?.rendered) void app.render();
  }

  override async _prepareContext(options: object) {
    const session = readSession();
    const base = await super._prepareContext(options);
    if (!session) return base;
    const gm = game.user.isGM;
    const actors = participantActors(session);
    const mine = actors.filter((a) => gm || a.isOwner);
    const pick = (current: string) => (mine.some((a) => a.uuid === current) ? current : (mine[0]?.uuid ?? ""));
    this.#buyer = pick(this.#buyer);
    this.#seller = pick(this.#seller);
    const options_ = (selected: string) => mine.map((a) => ({ uuid: a.uuid, name: a.name, selected: a.uuid === selected }));
    const names = new Map(session.participants.map((p) => [p.uuid, p.name]));

    const shop = getShop(session.shopId);
    const stock = Object.entries(shop ? readStock(shop) : {})
      .filter(([, e]) => e.quantity !== 0 && matchesShopText(e, this.#text))
      .sort((a, b) => a[1].name.localeCompare(b[1].name));
    const seller = mine.find((a) => a.uuid === this.#seller);
    const open = session.status === "building" || session.status === "quoted";
    const quote = openQuote(session);
    const sum = totals(session);
    const side = (which: Side) => session.lines.filter((l) => l.side === which).map((l) => ({
      key: l.key, name: l.name, img: l.img, quantity: l.quantity, owner: names.get(l.actorUuid),
      fair: gold(l.fair), total: l.fair === null ? "—" : gold(l.fair * l.quantity), shopPrice: gm ? gold(l.shopPrice) : "",
      editable: open && mine.some((a) => a.uuid === l.actorUuid),
    }));

    const amount = price(session);
    const payers = payerActors();
    const agreed = session.status === "agreed";
    const units = enabledDenominations().reverse();
    const fields = (uuid: string, confirmed: Purse | undefined) => units.map((d) => {
      const name = `m|${uuid}|${d}`;
      return { name, key: d, label: denominationLabel(d), value: this.#drafts.get(name) ?? String(confirmed?.[d] ?? 0) };
    });
    const funds = shop ? readFunds(shop) : 0;
    const distributor = payers.find((a) => a.uuid === session.distributor);

    return {
      ...base,
      gm, open,
      agreed,
      settling: agreed && amount !== 0,
      paying: amount > 0,
      due: gold(Math.abs(amount)),
      remaining: gold(amount - paidSum(session, readPayers())),
      funds: gm ? (funds === null ? "∞" : gold(funds)) : "",
      short: funds !== null && !!quote && -quote.amount > funds,
      rows: payers.map((a) => ({
        uuid: a.uuid, name: a.name, wealth: gold(total(readPurse(a))),
        confirmed: session.payments?.[a.uuid] ? gold(total(session.payments[a.uuid]!)) : "",
        fields: fields(a.uuid, amount > 0 ? session.payments?.[a.uuid] : undefined),
        mine: gm || a.isOwner,
      })),
      distributors: payers.map((a) => ({ uuid: a.uuid, name: a.name, selected: a.uuid === session.distributor })),
      distributorName: distributor?.name,
      canDistribute: agreed && amount < 0 && (gm || !!distributor?.isOwner),
      addable: gm ? holders().filter((a) => !payers.some((p) => p.uuid === a.uuid)).map((a) => ({ uuid: a.uuid, name: a.name })) : [],
      shop: session.shopName,
      face: names.get(session.face),
      status: t(`Trade.status.${session.status}`),
      text: this.#text,
      buyers: options_(this.#buyer),
      sellers: options_(this.#seller),
      shelf: stock.slice(0, SHELF_LIMIT).map(([ref, e]) => ({ ref, name: e.name, img: e.img, tier: e.tier, quantity: e.quantity ?? "∞" })),
      more: Math.max(0, stock.length - SHELF_LIMIT),
      inventory: seller ? inventory(seller).map((i) => ({ ref: i.id, name: i.name, img: i.img, quantity: i.system.quantity ?? 1 })) : [],
      buy: side("buy"),
      sell: side("sell"),
      buyTotal: gold(sum.buy),
      sellTotal: gold(sum.sell),
      net: net(sum.net),
      shopBuy: gm ? gold(sum.shopBuy) : "",
      unpriced: sum.unpriced,
      quotes: session.quotes.slice(-6).reverse().map((q) => ({
        who: q.userName, text: net(q.amount), current: q.revision === session.revision,
      })),
      current: quote && net(quote.amount),
      canAccept: open && !!quote && quote.by !== (gm ? "merchant" : "group"),
      amount: toInput(Math.abs(quote?.amount ?? sum.net)),
      merchantPays: (quote?.amount ?? sum.net) < 0,
      step: priceStep() / 10,
      unit: handfulLabel(),
    };
  }

  override async _onRender(context: object, options: object): Promise<void> {
    await super._onRender(context, options);
    if (this.element.dataset["bound"]) return;
    this.element.dataset["bound"] = "true";
    this.element.addEventListener("input", (event) => {
      const field = event.target as HTMLInputElement;
      if (field.name.startsWith("m|")) this.#drafts.set(field.name, field.value);
      if (field.name !== "filter") return;
      this.#text = field.value;
      void this.render({ parts: ["browse"] });
    });
    this.element.addEventListener("change", (event) => {
      const field = event.target as HTMLInputElement;
      if (field.name === "distributor" && field.value) void send({ type: "distributor", actorUuid: field.value });
      else if (field.name === "addPayer" && field.value) void savePayers([...readPayers(), field.value]);
      else if (field.name === "buyer") this.#buyer = field.value;
      else if (field.name === "seller") { this.#seller = field.value; void this.render({ parts: ["browse"] }); }
      else if (field.dataset["key"]) {
        const quantity = Math.max(0, Math.trunc(Number(field.value) || 0));
        void send({ type: "quantity", key: field.dataset["key"], quantity });
      }
    });
    this.element.addEventListener("dragstart", (event) => {
      const row = (event.target as HTMLElement).closest<HTMLElement>("li[data-ref]");
      if (row) event.dataTransfer?.setData("text/plain", JSON.stringify({ side: row.dataset["side"], ref: row.dataset["ref"] }));
    });
    this.element.addEventListener("dragover", (event) => event.preventDefault());
    this.element.addEventListener("drop", (event) => {
      event.preventDefault();
      const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
      if (game.user.isGM && data["type"] === "Actor" && typeof data["uuid"] === "string" && (event.target as HTMLElement).closest(".dhshei-settle")) {
        void this.#addPayer(data["uuid"]);
        return;
      }
      if (!(event.target as HTMLElement).closest(".dhshei-cart")) return;
      if ((data["side"] === "buy" || data["side"] === "sell") && typeof data["ref"] === "string") void this.#add(data["side"], data["ref"]);
    });
  }

  override async _onFirstRender(context: object, options: object): Promise<void> {
    await super._onFirstRender(context, options);
    this.element.addEventListener("contextmenu", (event) => {
      const row = (event.target as HTMLElement).closest<HTMLElement>("[data-payer]");
      if (!row || !game.user.isGM) return;
      event.preventDefault();
      void this.#removePayer(row.dataset["payer"] ?? "");
    });
  }

  async #addPayer(uuid: string): Promise<void> {
    const actor = (await fromUuid(uuid)) as FoundryActor | null;
    if (!uuid.startsWith("Actor.") || !actor || !isHolder(actor)) return ui.notifications.warn(t("Trade.notPayer"));
    await savePayers([...readPayers(), uuid]);
  }

  async #removePayer(uuid: string): Promise<void> {
    const actor = game.actors.get(uuid.replace("Actor.", ""));
    const sure = await DialogV2.confirm({
      window: { title: "DHSHEI.Trade.removePayer" },
      content: `<p>${t("Trade.removePayer")}: <strong>${foundry.utils.escapeHTML(actor?.name ?? uuid)}</strong></p>`,
    });
    if (sure) await savePayers(readPayers().filter((u) => u !== uuid));
  }

  /** The four fields of one actor, as typed. */
  #amounts(uuid: string): Purse {
    const purse = { ...EMPTY };
    for (const d of DENOMINATIONS) {
      const value = this.element.querySelector<HTMLInputElement>(`[name="m|${uuid}|${d}"]`)?.value;
      purse[d] = Math.max(0, Math.trunc(Number(value) || 0));
    }
    return purse;
  }

  static async pay(this: TradeApp, _e: Event, el: HTMLElement): Promise<void> {
    const uuid = el.dataset["uuid"] ?? "";
    await send({ type: "pay", actorUuid: uuid, amounts: this.#amounts(uuid) });
    for (const d of DENOMINATIONS) this.#drafts.delete(`m|${uuid}|${d}`);
  }

  static async distribute(this: TradeApp): Promise<void> {
    const shares = Object.fromEntries(readPayers().map((uuid) => [uuid, this.#amounts(uuid)] as const).filter(([, p]) => total(p) > 0));
    await send({ type: "distribute", shares });
  }

  async #add(side: Side, ref: string): Promise<void> {
    await send({ type: "add", side, ref, quantity: 1, actorUuid: side === "buy" ? this.#buyer : this.#seller });
  }

  static async add(this: TradeApp, _e: Event, el: HTMLElement): Promise<void> {
    await this.#add(el.dataset["side"] === "sell" ? "sell" : "buy", el.dataset["ref"] ?? "");
  }
  static async remove(this: TradeApp, _e: Event, el: HTMLElement): Promise<void> {
    await send({ type: "quantity", key: el.dataset["key"] ?? "", quantity: 0 });
  }
  static async quote(this: TradeApp): Promise<void> {
    const amount = fromInput(this.element.querySelector<HTMLInputElement>("[name=amount]")?.value ?? "");
    const direction = this.element.querySelector<HTMLSelectElement>("[name=direction]")?.value;
    const session = readSession();
    if (amount === null || !session) return ui.notifications.warn(t("Shop.enterValue"));
    await send({ type: "quote", amount: direction === "merchant" ? -amount : amount, revision: session.revision });
  }
  static async accept(this: TradeApp): Promise<void> {
    const session = readSession();
    if (session) await send({ type: "accept", revision: session.revision });
  }
  static async cancel(): Promise<void> {
    await send({ type: "cancel" });
  }
  static async finish(): Promise<void> {
    await closeSession();
  }
}
