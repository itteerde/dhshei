/** Runs on the active GM only: the single writer of the trading table. */
import { isInventoryItem, itemTier, payerUuids, readPurse } from "../adapters/daggerheart";
import { getShop, readFunds, readStock } from "../adapters/shopStore";
import { MODULE_ID, SESSION_SETTING } from "../constants";
import { readTierResolver } from "../adapters/tierStore";
import { basePrice, buyBackPrice, type PriceSubject } from "../domain/pricing";
import { readPriceBook, stockPricer } from "../adapters/priceStore";
import { total } from "../domain/money";
import { executeDeal } from "./dealExecutor";
import { queued } from "./queue";
import { priceOf } from "../domain/shop";
import { applyAction, isSession, settled, type Action, type TableContext, type LineInfo, type Session, type Side, type TradeError, type Who } from "../domain/trade";

const without = (session: Session, key: keyof Session): Session =>
  Object.fromEntries(Object.entries(session).filter(([k]) => k !== key)) as unknown as Session;

export function readSession(): Session | null {
  const raw = game.settings.get(MODULE_ID, SESSION_SETTING);
  return isSession(raw) ? raw : null;
}
const write = (session: Session | null) => game.settings.set(MODULE_ID, SESSION_SETTING, session ?? {});

async function lineInfo(session: Session, side: Side, actorUuid: string, ref: string): Promise<LineInfo | null> {
  if (side === "buy") {
    const base = stockPricer();
    const shop = getShop(session.shopId);
    const entry = shop && readStock(shop)[ref];
    return entry ? {
      name: entry.name, img: entry.img, available: entry.quantity,
      fair: base(entry), shopPrice: priceOf(entry, base),
    } : null;
  }
  const actor = (await fromUuid(actorUuid)) as FoundryActor | null;
  const item = actor?.items.get(ref);
  if (!item || !isInventoryItem(item)) return null;
  const origin = (item.toObject()["_stats"] as { compendiumSource?: string } | undefined)?.compendiumSource ?? null;
  const tierOf = readTierResolver();
  const tiered = <T extends PriceSubject>(s: T) => ({ ...s, tier: tierOf(s) });
  const fair = buyBackPrice(basePrice(tiered({ uuid: item.uuid, name: item.name, type: item.type, tier: itemTier(item), origin }), readPriceBook()).price);
  return { name: item.name, img: item.img, available: item.system.quantity ?? 1, fair, shopPrice: null };
}

async function who(session: Session, user: FoundryUser): Promise<Who> {
  const owned = new Set<string>();
  for (const uuid of new Set([...session.participants.map((p) => p.uuid), ...payerUuids(session.face)])) {
    const actor = (await fromUuid(uuid)) as FoundryActor | null;
    if (actor?.testUserPermission(user, "OWNER")) owned.add(uuid);
  }
  return { userName: user.name, isGM: user.isGM, owned };
}

async function tableContext(session: Session): Promise<TableContext> {
  const shop = getShop(session.shopId);
  const payers = payerUuids(session.face);
  const wealth: Record<string, number> = {};
  for (const uuid of payers) {
    const actor = (await fromUuid(uuid)) as FoundryActor | null;
    if (actor) wealth[uuid] = total(readPurse(actor));
  }
  return { payers, wealth, funds: shop ? readFunds(shop) : 0 };
}

/** Stock or inventories may have changed since a line was added. */
async function stillAvailable(session: Session): Promise<boolean> {
  const wanted = new Map<string, { line: Session["lines"][number]; quantity: number }>();
  for (const line of session.lines) {
    const id = `${line.side}|${line.side === "sell" ? line.actorUuid : ""}|${line.ref}`;
    wanted.set(id, { line, quantity: (wanted.get(id)?.quantity ?? 0) + line.quantity });
  }
  for (const { line, quantity } of wanted.values()) {
    const info = await lineInfo(session, line.side, line.actorUuid, line.ref);
    if (!info || (info.available !== null && quantity > info.available)) return false;
  }
  return true;
}

export const handle = (action: Action, user: FoundryUser): Promise<TradeError | "ok" | "failed"> =>
  queued(async () => {
    const session = readSession();
    if (!session) return "closed";
    const line = action.type === "quantity" ? session.lines.find((l) => l.key === action.key) : undefined;
    const target = action.type === "add" ? action : line;
    const info = target ? await lineInfo(session, target.side, target.actorUuid, target.ref) : null;
    const context = await tableContext(session);
    const result = applyAction(session, action, await who(session, user), info, () => foundry.utils.randomID(), context);
    if (!result.ok) return result.code;
    if (action.type === "accept" && !(await stillAvailable(result.session))) return "unavailable";
    await write(result.session);
    if (!settled(result.session)) return "ok";
    const code = await executeDeal(result.session, user.name);
    // On failure the deal stays agreed, so funds can be moved and the button pressed again.
    if (code !== "ok") {
      await write(without(result.session, "payer"));
      return code;
    }
    await write({ ...result.session, status: "done" });
    return "ok";
  }).catch((error: unknown) => {
    console.error(`${MODULE_ID} | trade failed`, error);
    return "failed" as const;
  });

export const openSession = (shopId: string, participants: Session["participants"], face: string): Promise<void> =>
  queued(async () => {
    const shop = getShop(shopId);
    if (!shop || !game.user.isGM) return;
    await write({
      id: foundry.utils.randomID(), shopId, shopName: shop.name, face, participants,
      revision: 0, lines: [], quotes: [], status: "building",
    });
  });

export const closeSession = (): Promise<void> => queued(async () => { if (game.user.isGM) await write(null); });
