import { describe, expect, it } from "vitest";
import { INITIAL_DEFAULTS, bulkEdit, isStockEntry, newEntries, priceOf } from "../../src/domain/shop";

const defaults = INITIAL_DEFAULTS;
const base = (e: { type: string }) => (e.type === "weapon" ? 30 : null);
let n = 0;
const sword = { uuid: "a", name: "Sword", img: "", type: "weapon", tier: 1 };
const potion = { uuid: "b", name: "Potion", img: "", type: "consumable", tier: null };
const stock = () => newEntries({}, [sword, potion, sword], defaults, () => `e${n++}`);

describe("shop stock", () => {
  it("adds each item once with its type's quantity, keeping existing ones", () => {
    const first = stock();
    expect(Object.values(first).map((e) => e.quantity)).toEqual([1, 5]);
    expect(newEntries(first, [sword], defaults, () => "x")).toEqual({});
    expect(Object.values(first).every(isStockEntry)).toBe(true);
  });
  it("applies a factor to the effective price and skips unpriced entries", () => {
    const first = stock();
    const changed = Object.values(bulkEdit(first, Object.keys(first), { kind: "factor", value: 1.25, step: 10 }, base));
    expect(changed).toHaveLength(1);
    expect(priceOf(changed[0]!, base)).toBe(40);
  });
});
