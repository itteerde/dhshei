/** The shared trading table: cart, quotes, agreement. Amounts are coins; positive means the group pays. */
import { DENOMINATIONS, isAmount, total, type Purse } from "./money";

export type Side = "buy" | "sell";
export type Party = "group" | "merchant";
export type Status = "building" | "quoted" | "agreed" | "done" | "cancelled";

export interface LineInfo {
  readonly name: string;
  readonly img: string;
  /** Neutral price from the price table, without shop or customer adjustments. */
  readonly fair: number | null;
  /** What this shop asks; shown to the GM only. */
  readonly shopPrice: number | null;
  /** null = unlimited. */
  readonly available: number | null;
}

export interface CartLine extends Omit<LineInfo, "available"> {
  readonly key: string;
  readonly side: Side;
  /** Recipient of a bought item, or seller of a sold one. */
  readonly actorUuid: string;
  /** Stock entry id (buy) or item id (sell). */
  readonly ref: string;
  readonly quantity: number;
}

export interface Quote { readonly by: Party; readonly userName: string; readonly amount: number; readonly revision: number }

export interface Session {
  readonly id: string;
  readonly shopId: string;
  readonly shopName: string;
  readonly face: string;
  readonly participants: readonly { readonly uuid: string; readonly name: string }[];
  /** Changes with every cart change and voids open quotes. */
  readonly revision: number;
  readonly lines: readonly CartLine[];
  readonly quotes: readonly Quote[];
  readonly status: Status;
  /** Payment step: what each paying actor has confirmed. */
  readonly payments?: Readonly<Record<string, Purse>>;
  /** Payout step: the actor whose owner shares out the gold, and the shares. */
  readonly distributor?: string;
  readonly shares?: Readonly<Record<string, Purse>>;
}

/** What the GM knows beyond the session. */
export interface TableContext {
  readonly payers: readonly string[];
  /** Total wealth per actor, in coins. */
  readonly wealth: Readonly<Record<string, number>>;
  /** The merchant's gold; null = unlimited. */
  readonly funds: number | null;
}

export type Action =
  | { readonly type: "add"; readonly side: Side; readonly actorUuid: string; readonly ref: string; readonly quantity: number }
  | { readonly type: "quantity"; readonly key: string; readonly quantity: number }
  | { readonly type: "quote"; readonly amount: number; readonly revision: number }
  | { readonly type: "accept"; readonly revision: number }
  | { readonly type: "cancel" }
  | { readonly type: "pay"; readonly actorUuid: string; readonly amounts: Purse }
  | { readonly type: "distributor"; readonly actorUuid: string }
  | { readonly type: "distribute"; readonly shares: Readonly<Record<string, Purse>> };

export interface Who { readonly userName: string; readonly isGM: boolean; readonly owned: ReadonlySet<string> }

export type TradeError = "denied" | "closed" | "unavailable" | "notEnough" | "invalid" | "stale" | "noQuote" | "noFunds" | "tooMuch" | "mismatch" | "notEnoughGold";
export type Outcome = { readonly ok: true; readonly session: Session } | { readonly ok: false; readonly code: TradeError };

const fail = (code: TradeError): Outcome => ({ ok: false, code });
const ok = (session: Session): Outcome => ({ ok: true, session });

export const openQuote = (session: Session): Quote | null => {
  const last = session.quotes.at(-1);
  return last && last.revision === session.revision ? last : null;
};

export const participates = (session: Session, who: Who): boolean =>
  who.isGM || who.owned.size > 0;

/** Units of one stock entry (or one actor's item) already in the cart, ignoring one line. */
function inCart(session: Session, side: Side, actorUuid: string, ref: string, ignore: string): number {
  return session.lines
    .filter((l) => l.key !== ignore && l.side === side && l.ref === ref && (side === "buy" || l.actorUuid === actorUuid))
    .reduce((sum, l) => sum + l.quantity, 0);
}

/** The agreed price: positive means the group pays. */
export const price = (session: Session): number => openQuote(session)?.amount ?? 0;

export const paidSum = (session: Session, payers: readonly string[]): number =>
  payers.reduce((sum, uuid) => sum + (session.payments?.[uuid] ? total(session.payments[uuid]!) : 0), 0);

/** Whether an agreed deal has everything it needs to be executed. */
export function settled(session: Session, payers: readonly string[]): boolean {
  if (session.status !== "agreed") return false;
  const amount = price(session);
  if (amount > 0) return paidSum(session, payers) === amount;
  return amount === 0 || !!session.shares;
}

function settle(session: Session, action: Action, who: Who, context: TableContext): Outcome {
  const amount = price(session);
  if (action.type === "cancel") return who.isGM ? ok({ ...session, status: "cancelled" }) : fail("denied");
  if (action.type === "distributor") {
    if (!who.isGM) return fail("denied");
    return amount < 0 && context.payers.includes(action.actorUuid) ? ok({ ...session, distributor: action.actorUuid }) : fail("invalid");
  }
  if (action.type === "pay") {
    if (amount <= 0) return fail("invalid");
    if (!context.payers.includes(action.actorUuid) || !(who.isGM || who.owned.has(action.actorUuid))) return fail("denied");
    const own = total(action.amounts);
    if (own > (context.wealth[action.actorUuid] ?? 0)) return fail("notEnoughGold");
    const others = paidSum(session, context.payers.filter((u) => u !== action.actorUuid));
    if (others + own > amount) return fail("tooMuch");
    return ok({ ...session, payments: { ...session.payments, [action.actorUuid]: action.amounts } });
  }
  if (action.type === "distribute") {
    if (amount >= 0) return fail("invalid");
    if (!who.isGM && !(session.distributor && who.owned.has(session.distributor))) return fail("denied");
    if (session.shares) return fail("closed");
    const entries = Object.entries(action.shares);
    if (entries.some(([uuid]) => !context.payers.includes(uuid))) return fail("invalid");
    if (entries.reduce((sum, [, purse]) => sum + total(purse), 0) !== -amount) return fail("mismatch");
    return ok({ ...session, shares: action.shares });
  }
  return fail("closed");
}

const changed = (session: Session, lines: readonly CartLine[]): Outcome =>
  ok({ ...session, lines, revision: session.revision + 1, status: "building" });

const isQuantity = (n: number): boolean => Number.isSafeInteger(n) && n >= 0 && n <= 9999;

/** `info` describes the item of an add or quantity action, as read by the GM; never taken from the player. */
export function applyAction(
  session: Session, action: Action, who: Who, info: LineInfo | null, newKey: () => string,
  context: TableContext = { payers: [], wealth: {}, funds: null },
): Outcome {
  if (!participates(session, who)) return fail("denied");
  if (session.status === "done" || session.status === "cancelled") return fail("closed");
  if (session.status === "agreed") return settle(session, action, who, context);
  const mayEdit = (actorUuid: string) => who.isGM || who.owned.has(actorUuid);

  switch (action.type) {
    case "add": {
      const { side, actorUuid, ref, quantity } = action;
      if (!isQuantity(quantity) || quantity === 0) return fail("invalid");
      if (!session.participants.some((p) => p.uuid === actorUuid) || !mayEdit(actorUuid)) return fail("denied");
      if (!info) return fail("unavailable");
      const existing = session.lines.find((l) => l.side === side && l.actorUuid === actorUuid && l.ref === ref);
      const total = inCart(session, side, actorUuid, ref, "") + quantity;
      if (info.available !== null && total > info.available) return fail("notEnough");
      if (existing) {
        return changed(session, session.lines.map((l) => (l === existing ? { ...l, quantity: l.quantity + quantity } : l)));
      }
      const { name, img, fair, shopPrice } = info;
      return changed(session, [...session.lines, { key: newKey(), side, actorUuid, ref, quantity, name, img, fair, shopPrice }]);
    }
    case "quantity": {
      const line = session.lines.find((l) => l.key === action.key);
      if (!line) return fail("unavailable");
      if (!mayEdit(line.actorUuid)) return fail("denied");
      if (!isQuantity(action.quantity)) return fail("invalid");
      if (action.quantity === 0) return changed(session, session.lines.filter((l) => l !== line));
      if (!info) return fail("unavailable");
      const total = inCart(session, line.side, line.actorUuid, line.ref, line.key) + action.quantity;
      if (info.available !== null && total > info.available) return fail("notEnough");
      return changed(session, session.lines.map((l) => (l === line ? { ...l, quantity: action.quantity } : l)));
    }
    case "quote": {
      if (action.revision !== session.revision) return fail("stale");
      if (!session.lines.length || !Number.isSafeInteger(action.amount)) return fail("invalid");
      const quote: Quote = { by: who.isGM ? "merchant" : "group", userName: who.userName, amount: action.amount, revision: session.revision };
      return ok({ ...session, quotes: [...session.quotes, quote].slice(-20), status: "quoted" });
    }
    case "accept": {
      const quote = openQuote(session);
      if (!quote || action.revision !== session.revision) return fail(quote ? "stale" : "noQuote");
      // Only the other side can accept.
      if (quote.by === (who.isGM ? "merchant" : "group")) return fail("denied");
      if (context.funds !== null && -quote.amount > context.funds) return fail("noFunds");
      return ok({ ...session, status: "agreed" });
    }
    case "cancel":
      return ok({ ...session, status: "cancelled" });
    default:
      return fail("invalid");
  }
}

export function totals(session: Session) {
  const sum = (side: Side, field: "fair" | "shopPrice") =>
    session.lines.filter((l) => l.side === side).reduce((s, l) => s + (l[field] ?? 0) * l.quantity, 0);
  const buy = sum("buy", "fair");
  const sell = sum("sell", "fair");
  return { buy, sell, net: buy - sell, shopBuy: sum("buy", "shopPrice"), unpriced: session.lines.filter((l) => l.fair === null).length };
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;

const parsePurse = (x: unknown): Purse | null =>
  isRecord(x) && DENOMINATIONS.every((d) => isAmount(x[d])) ? (Object.fromEntries(DENOMINATIONS.map((d) => [d, x[d]])) as Purse) : null;

export function parseAction(x: unknown): Action | null {
  if (!isRecord(x)) return null;
  const { type, side, actorUuid, ref, key, quantity, amount, revision } = x;
  const int = Number.isSafeInteger;
  if (type === "add" && (side === "buy" || side === "sell") && typeof actorUuid === "string" && typeof ref === "string" && int(quantity)) {
    return { type, side, actorUuid, ref, quantity: quantity as number };
  }
  if (type === "quantity" && typeof key === "string" && int(quantity)) return { type, key, quantity: quantity as number };
  if (type === "quote" && int(amount) && int(revision)) return { type, amount: amount as number, revision: revision as number };
  if (type === "accept" && int(revision)) return { type, revision: revision as number };
  if (type === "cancel") return { type };
  if (type === "distributor" && typeof actorUuid === "string") return { type, actorUuid };
  if (type === "pay" && typeof actorUuid === "string") {
    const amounts = parsePurse(x["amounts"]);
    return amounts && { type, actorUuid, amounts };
  }
  if (type === "distribute" && Array.isArray(x["shares"])) {
    // Sent as a list: actor UUIDs contain dots, which flag keys would split.
    const shares: Record<string, Purse> = {};
    for (const share of x["shares"] as unknown[]) {
      const purse = isRecord(share) ? parsePurse(share["amounts"]) : null;
      if (!purse || !isRecord(share) || typeof share["actorUuid"] !== "string") return null;
      shares[share["actorUuid"]] = purse;
    }
    return { type, shares };
  }
  return null;
}

export const isSession = (x: unknown): x is Session =>
  isRecord(x) && typeof x["id"] === "string" && Array.isArray(x["lines"]) && Array.isArray(x["quotes"]) && Array.isArray(x["participants"]);
