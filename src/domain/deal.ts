/** Turns an agreed cart and the payments into per-actor changes. Pure; the caller applies them in one batch. */
import { type Denomination, type Purse, pay, receive, total } from "./money";
import type { Holding, ItemSnapshot, SidePlan } from "./transfer";

export interface DealInput {
  readonly holdings: ReadonlyMap<string, Holding>;
  readonly sells: readonly { actorUuid: string; itemId: string; quantity: number }[];
  readonly buys: readonly { actorUuid: string; item: ItemSnapshot; quantity: number }[];
  /** Coins each actor pays. */
  readonly payments: Readonly<Record<string, number>>;
  /** Units each actor receives. */
  readonly payouts: Readonly<Record<string, Purse>>;
  readonly enabled: readonly Denomination[];
  readonly newId: () => string;
}

export type DealError = "unavailable" | "notEnough" | "notEnoughGold";
export type DealResult =
  | { ok: true; plans: Map<string, SidePlan>; bought: { actorUuid: string; name: string; quantity: number; targetId: string }[] }
  | { ok: false; code: DealError };

export function planDeal(input: DealInput): DealResult {
  const plans = new Map<string, SidePlan>();
  const plan = (uuid: string): SidePlan => {
    let found = plans.get(uuid);
    if (!found) plans.set(uuid, (found = { create: [], update: [], remove: [], purse: null }));
    return found;
  };
  const fail = (code: DealError): DealResult => ({ ok: false, code });
  // Quantities left per existing item, keyed by actor and item.
  const left = new Map<string, number>();
  const key = (actor: string, item: string) => `${actor}|${item}`;

  for (const sale of input.sells) {
    const item = input.holdings.get(sale.actorUuid)?.items.find((i) => i.id === sale.itemId);
    if (!item) return fail("unavailable");
    const rest = (left.get(key(sale.actorUuid, item.id)) ?? item.quantity) - sale.quantity;
    if (rest < 0) return fail("notEnough");
    left.set(key(sale.actorUuid, item.id), rest);
  }

  const bought: { actorUuid: string; name: string; quantity: number; targetId: string }[] = [];
  const fresh = new Map<string, { id: string; quantity: number }>();
  for (const { actorUuid, item, quantity } of input.buys) {
    const holding = input.holdings.get(actorUuid);
    if (!holding) return fail("unavailable");
    const actorPlan = plan(actorUuid);
    const note = (targetId: string, n: number) => bought.push({ actorUuid, name: item.name, quantity: n, targetId });
    if (item.stackKey === null) {
      for (let n = 0; n < quantity; n++) {
        const id = input.newId();
        actorPlan.create.push({ id, quantity: 1, data: item.data });
        note(id, 1);
      }
      continue;
    }
    // A stack that is being sold out completely is not merged into.
    const stack = holding.items.find((i) => i.stackKey === item.stackKey && left.get(key(actorUuid, i.id)) !== 0);
    if (stack) {
      left.set(key(actorUuid, stack.id), (left.get(key(actorUuid, stack.id)) ?? stack.quantity) + quantity);
      note(stack.id, quantity);
      continue;
    }
    const newKey = key(actorUuid, item.stackKey);
    const pending = fresh.get(newKey) ?? { id: input.newId(), quantity: 0 };
    pending.quantity += quantity;
    fresh.set(newKey, pending);
    const created = actorPlan.create.find((c) => c.id === pending.id);
    if (created) created.quantity = pending.quantity;
    else actorPlan.create.push({ id: pending.id, quantity: pending.quantity, data: item.data });
    note(pending.id, quantity);
  }

  for (const [id, quantity] of left) {
    const [actor = "", item = ""] = id.split("|");
    if (quantity === 0) plan(actor).remove.push(item);
    else plan(actor).update.push({ id: item, quantity });
  }

  for (const [uuid, coins] of Object.entries(input.payments)) {
    if (coins === 0) continue;
    const holding = input.holdings.get(uuid);
    const purse = holding && pay(holding.purse, coins, input.enabled);
    if (!purse) return fail("notEnoughGold");
    plan(uuid).purse = purse;
  }
  for (const [uuid, added] of Object.entries(input.payouts)) {
    if (total(added) === 0) continue;
    const holding = input.holdings.get(uuid);
    if (!holding) return fail("unavailable");
    plan(uuid).purse = receive(holding.purse, added, input.enabled);
  }
  return { ok: true, plans, bought };
}
