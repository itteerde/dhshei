import { describe, expect, it } from "vitest";
import { DENOMINATIONS, EMPTY } from "../../src/domain/money";
import { parseRequest } from "../../src/domain/request";
import { planTransfer, type Holding, type ItemSnapshot, type TransferInput } from "../../src/domain/transfer";

const item = (id: string, quantity: number, stackKey: string | null): ItemSnapshot => ({ id, name: id, quantity, stackKey, data: {} });
const holding = (items: ItemSnapshot[] = [], handfuls = 0): Holding => ({ items, purse: { ...EMPTY, handfuls } });
let n = 0;
const run = (over: Partial<TransferInput>) =>
  planTransfer({ from: null, to: null, granted: [], lines: [], coins: 0, enabled: DENOMINATIONS, newId: () => `new${n++}`, ...over });

describe("planTransfer", () => {
  it("splits a stack and merges into the target stack", () => {
    const result = run({ from: holding([item("a", 3, "rope")]), to: holding([item("b", 1, "rope")]), lines: [{ id: "a", quantity: 2 }] });
    expect(result).toMatchObject({ ok: true, from: { update: [{ id: "a", quantity: 1 }] }, to: { update: [{ id: "b", quantity: 3 }] } });
  });
  it("creates single copies of unstackable items", () => {
    const result = run({ to: holding(), granted: [item("x", 1, null)], lines: [{ id: "x", quantity: 2 }] });
    expect(result.ok && result.to.create.length).toBe(2);
    expect(result.ok && result.moved.length).toBe(2);
  });
  it("moves gold and rejects overdrafts", () => {
    expect(run({ from: holding([], 5), to: holding(), coins: 30 })).toMatchObject({ ok: true, to: { purse: { handfuls: 3 } } });
    expect(run({ from: holding([], 1), to: holding(), coins: 30 })).toEqual({ ok: false, code: "notEnoughGold" });
  });
  it("rejects bad lines", () => {
    const from = holding([item("a", 1, "a")]);
    expect(run({ from, lines: [{ id: "a", quantity: 2 }] })).toEqual({ ok: false, code: "notEnough" });
    expect(run({ from, lines: [{ id: "z", quantity: 1 }] })).toEqual({ ok: false, code: "missingItem" });
    expect(run({ from, lines: [{ id: "a", quantity: 1 }, { id: "a", quantity: 1 }] })).toEqual({ ok: false, code: "invalid" });
    expect(run({ from })).toEqual({ ok: false, code: "empty" });
    expect(run({ coins: 1 })).toEqual({ ok: false, code: "invalid" });
  });
});

describe("parseRequest", () => {
  it("accepts a valid request and rejects negative amounts", () => {
    const request = { id: "1", from: "Actor.a", to: null, lines: [{ id: "i", quantity: 1 }], coins: 0 };
    expect(parseRequest(request)).toEqual(request);
    expect(parseRequest({ ...request, coins: -1 })).toBeNull();
    expect(parseRequest({ ...request, lines: [{ id: "i", quantity: 1.5 }] })).toBeNull();
  });
});
