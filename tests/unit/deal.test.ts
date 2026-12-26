import { describe, expect, it } from "vitest";
import { planDeal, type DealInput } from "../../src/domain/deal";
import { DENOMINATIONS, EMPTY } from "../../src/domain/money";
import type { Holding, ItemSnapshot } from "../../src/domain/transfer";

const item = (id: string, quantity: number, stackKey: string | null): ItemSnapshot => ({ id, name: id, quantity, stackKey, data: {} });
const hold = (items: ItemSnapshot[], handfuls = 0): Holding => ({ items, purse: { ...EMPTY, handfuls } });
let n = 0;
const run = (over: Partial<DealInput>) => planDeal({
  holdings: new Map([["a", hold([item("rope", 2, "rope")], 5)], ["b", hold([], 1)]]),
  sells: [], buys: [], payments: {}, payouts: {}, enabled: DENOMINATIONS, newId: () => `n${n++}`, ...over,
});

describe("planDeal", () => {
  it("sells, buys for another actor and splits payment", () => {
    const result = run({
      sells: [{ actorUuid: "a", itemId: "rope", quantity: 1 }],
      buys: [{ actorUuid: "b", item: item("sword", 1, null), quantity: 2 }],
      payments: { a: 30, b: 10 },
    });
    if (!result.ok) throw new Error(result.code);
    expect(result.plans.get("a")).toMatchObject({ update: [{ id: "rope", quantity: 1 }], purse: { handfuls: 2 } });
    expect(result.plans.get("b")!.create).toHaveLength(2);
    expect(result.plans.get("b")!.purse).toEqual(EMPTY);
  });
  it("does not merge a purchase into a stack that is sold out", () => {
    const result = run({
      sells: [{ actorUuid: "a", itemId: "rope", quantity: 2 }],
      buys: [{ actorUuid: "a", item: item("x", 1, "rope"), quantity: 1 }],
    });
    expect(result.ok && result.plans.get("a")).toMatchObject({ remove: ["rope"], create: [{ quantity: 1 }] });
  });
  it("fails as a whole when anything is missing", () => {
    expect(run({ sells: [{ actorUuid: "a", itemId: "rope", quantity: 3 }] })).toEqual({ ok: false, code: "notEnough" });
    expect(run({ payments: { b: 20 } })).toEqual({ ok: false, code: "notEnoughGold" });
    expect(run({ sells: [{ actorUuid: "a", itemId: "gone", quantity: 1 }] })).toEqual({ ok: false, code: "unavailable" });
  });
});
