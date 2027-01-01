/** The shared trading table: cart, quotes, agreement. Amounts are coins; positive means the group pays. */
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
  /** The actor that pays, or receives, once agreed. */
  readonly payer?: string;
}

/** What the GM knows beyond the session. */
export interface TableContext {
  /** Actors that may pay or receive: the face and, if its owner has it, the party. */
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
  | { readonly type: "settle"; readonly actorUuid: string };

export interface Who { readonly userName: string; readonly isGM: boolean; readonly owned: ReadonlySet<string> }

export type TradeError = "denied" | "closed" | "unavailable" | "notEnough" | "invalid" | "stale" | "noQuote" | "noFunds" | "notEnoughGold";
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

/** Whether an agreed deal has everything it needs to be executed. */
export const settled = (session: Session): boolean =>
  session.status === "agreed" && (price(session) === 0 || !!session.payer);

function settle(session: Session, action: Action, who: Who, context: TableContext): Outcome {
  if (action.type === "cancel") return who.isGM ? ok({ ...session, status: "cancelled" }) : fail("denied");
  const amount = price(session);
  if (action.type !== "settle" || amount === 0) return fail("closed");
  const { actorUuid } = action;
  const allowed = who.isGM || (who.owned.has(session.face) && who.owned.has(actorUuid));
  if (!context.payers.includes(actorUuid) || !allowed) return fail("denied");
  if (amount > (context.wealth[actorUuid] ?? 0)) return fail("notEnoughGold");
  return ok({ ...session, payer: actorUuid });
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
  if (type === "settle" && typeof actorUuid === "string") return { type, actorUuid };
  return null;
}

export const isSession = (x: unknown): x is Session =>
  isRecord(x) && typeof x["id"] === "string" && Array.isArray(x["lines"]) && Array.isArray(x["quotes"]) && Array.isArray(x["participants"]);
