/** Moves items, gold, stock and merchant funds of a settled deal in one batch. Active GM only. */
import { enabledDenominations, isInventoryItem, itemTier, operations, readHolding, snapshot } from "../adapters/daggerheart";
import { getShop, readFunds, readStock } from "../adapters/shopStore";
import { MODULE_ID } from "../constants";
import { planDeal, type DealInput } from "../domain/deal";
import { total } from "../domain/money";
import type { StockEntry } from "../domain/shop";
import { price, type Session, type TradeError } from "../domain/trade";
import type { Holding, ItemSnapshot } from "../domain/transfer";
import { appendLedger } from "./transferService";

async function actorOf(uuid: string): Promise<FoundryActor> {
  const actor = (await fromUuid(uuid)) as FoundryActor | null;
  if (!actor) throw new Error(`Missing actor ${uuid}`);
  return actor;
}
const unquantifiable = (actor: FoundryActor) => actor.system.metadata?.unquantifiable ?? [];

/** The item a stock entry stands for, as it would be on this actor. */
async function stockItem(entry: StockEntry, unstackable: readonly string[]): Promise<ItemSnapshot | null> {
  if (entry.data) {
    const data = entry.data;
    const fake = { id: entry.uuid, name: entry.name, type: entry.type, img: entry.img, system: {}, toObject: () => structuredClone(data) };
    return snapshot(fake as unknown as FoundryItem, entry.uuid, unstackable);
  }
  const item = (await fromUuid(entry.uuid)) as FoundryItem | null;
  if (!item || !isInventoryItem(item)) return null;
  const made = snapshot(item, entry.uuid, unstackable);
  // Remember where a bought item came from, so selling it back finds its price.
  const stats = made.data["_stats"] as object | undefined;
  return { ...made, data: { ...made.data, _stats: { ...stats, compendiumSource: entry.uuid } } };
}

export async function executeDeal(session: Session, payers: readonly string[], userName: string): Promise<TradeError | "ok"> {
  const shop = getShop(session.shopId);
  if (!shop) return "unavailable";
  // Written in the same batch as the movement, so a deal can never run twice.
  if ((shop.getFlag(MODULE_ID, "shop") as { lastDeal?: string }).lastDeal === session.id) return "ok";

  const amount = price(session);
  const funds = readFunds(shop);
  if (funds !== null && funds + amount < 0) return "noFunds";

  const payments = Object.fromEntries(payers.flatMap((uuid) => {
    const purse = amount > 0 ? session.payments?.[uuid] : undefined;
    return purse ? [[uuid, total(purse)]] : [];
  }));
  const payouts = amount < 0 ? { ...session.shares } : {};

  const uuids = new Set([...session.lines.map((l) => l.actorUuid), ...Object.keys(payments), ...Object.keys(payouts)]);
  const actors = new Map<string, FoundryActor>();
  const holdings = new Map<string, Holding>();
  for (const uuid of uuids) {
    const actor = await actorOf(uuid);
    actors.set(uuid, actor);
    holdings.set(uuid, readHolding(actor, unquantifiable(actor)));
  }

  const stock = readStock(shop);
  const stockChanges: Record<string, unknown> = {};
  const buys: DealInput["buys"][number][] = [];
  const taken = new Map<string, number>();
  for (const line of session.lines.filter((l) => l.side === "buy")) {
    const entry = stock[line.ref];
    const item = entry && (await stockItem(entry, unquantifiable(actors.get(line.actorUuid)!)));
    if (!entry || !item) return "unavailable";
    buys.push({ actorUuid: line.actorUuid, item, quantity: line.quantity });
    taken.set(line.ref, (taken.get(line.ref) ?? 0) + line.quantity);
  }
  for (const [ref, quantity] of taken) {
    const entry = stock[ref]!;
    if (entry.quantity === null) continue;
    if (quantity > entry.quantity) return "notEnough";
    stockChanges[`flags.${MODULE_ID}.shop.entries.${ref}.quantity`] = entry.quantity - quantity;
  }

  // Sold items join the stock: an identical entry grows, otherwise a new one keeps the item's data.
  const sells: DealInput["sells"][number][] = [];
  const soldEntries = new Map<string, { id: string; entry: StockEntry; key: string | null }>();
  for (const line of session.lines.filter((l) => l.side === "sell")) {
    const item = actors.get(line.actorUuid)!.items.get(line.ref);
    if (!item) return "unavailable";
    sells.push({ actorUuid: line.actorUuid, itemId: line.ref, quantity: line.quantity });
    const sold = snapshot(item, item.id, []);
    const source = (item.toObject()["_stats"] as { compendiumSource?: string } | undefined)?.compendiumSource;

    let match = [...soldEntries.values()].find((s) => s.key === sold.stackKey);
    if (!match) {
      for (const [id, entry] of Object.entries(stock)) {
        if (!entry.data && entry.uuid !== source) continue;
        // Both keys ignore the actor's stacking rules: in the shop, identical items share one entry.
        const existing = await stockItem(entry, []);
        if (existing?.stackKey === sold.stackKey) {
          match = { id, key: sold.stackKey, entry };
          break;
        }
      }
      match ??= {
        id: foundry.utils.randomID(), key: sold.stackKey,
        entry: {
          uuid: `sold.${foundry.utils.randomID()}`, name: item.name, img: item.img, type: item.type,
          tier: itemTier(item),
          quantity: 0, price: null, data: sold.data as Record<string, unknown>,
        },
      };
      soldEntries.set(match.id, match);
    }
    const base = (stockChanges[`flags.${MODULE_ID}.shop.entries.${match.id}.quantity`] as number | undefined) ?? match.entry.quantity;
    if (base === null) continue; // unlimited stays unlimited
    const quantity = base + line.quantity;
    if (stock[match.id]) stockChanges[`flags.${MODULE_ID}.shop.entries.${match.id}.quantity`] = quantity;
    else match.entry = { ...match.entry, quantity };
  }
  for (const [id, { entry }] of soldEntries) {
    if (!stock[id]) stockChanges[`flags.${MODULE_ID}.shop.entries.${id}`] = entry;
  }

  const plan = planDeal({
    holdings, sells, buys, payments, payouts,
    enabled: enabledDenominations(), newId: () => foundry.utils.randomID(),
  });
  if (!plan.ok) return plan.code;

  stockChanges[`flags.${MODULE_ID}.shop.lastDeal`] = session.id;
  if (funds !== null) stockChanges[`flags.${MODULE_ID}.shop.funds`] = funds + amount;
  await foundry.documents.modifyBatch([
    ...[...plan.plans].flatMap(([uuid, p]) => operations(actors.get(uuid)!, p)),
    { action: "update", documentName: "JournalEntry", updates: [{ _id: shop.id, ...stockChanges }] },
  ]);

  const list = (side: "buy" | "sell") => session.lines.filter((l) => l.side === side)
    .map((l) => `${l.quantity} × ${l.name} (${actors.get(l.actorUuid)!.name})`).join(", ");
  const face = session.participants.find((p) => p.uuid === session.face);
  try {
    await appendLedger({
      id: session.id, at: Date.now(), userName, coins: Math.abs(amount), moved: [], reverses: null,
      from: face ?? null, to: { uuid: shop.id, name: shop.name },
      summary: [list("buy") && `+ ${list("buy")}`, list("sell") && `− ${list("sell")}`, amount < 0 ? "received" : "paid"].filter(Boolean).join(" | "),
    });
  } catch (error) {
    console.error(`${MODULE_ID} | ledger write failed`, session, error);
  }
  return "ok";
}
