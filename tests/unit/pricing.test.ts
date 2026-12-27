import { describe, expect, it } from "vitest";
import { basePrice, buildBook, buyBackPrice, mergePrices, parsePriceData, withOverrides, type PriceData } from "../../src/domain/pricing";

const sword = { uuid: "C.sword", name: "Sword", type: "weapon", tier: 2 };
const potion = { uuid: "C.potion", name: "Potion", type: "consumable", tier: null };
const empty: PriceData = { items: [], types: {} };

describe("pricing", () => {
  it("uses tier averages and halves them for buying back", () => {
    expect(basePrice(sword, buildBook(empty))).toEqual({ price: 150, source: "tier" });
    expect(buyBackPrice(15)).toBe(7);
    expect(buyBackPrice(null)).toBeNull();
  });
  it("prefers override, then original, then type default", () => {
    const book = buildBook({ ...withOverrides(empty, [sword], 0), types: { consumable: 20 } });
    expect(basePrice(sword, book)).toEqual({ price: 0, source: "override" });
    expect(basePrice({ ...sword, uuid: "Item.copy", name: "Renamed", origin: "C.sword" }, book).source).toBe("copy");
    expect(basePrice(potion, book)).toEqual({ price: 20, source: "type" });
    expect(basePrice(potion, buildBook(empty)).price).toBeNull();
  });
  it("removes an override", () => {
    expect(withOverrides(withOverrides(empty, [sword], 5), [sword], null).items).toEqual([]);
  });
  it("imports by id, then by name, and ignores bad rows", () => {
    const file = parsePriceData({ items: [{ uuid: "other", name: "potion", type: "consumable", price: 9 }, { uuid: 1 }], types: { loot: -1 } })!;
    const result = mergePrices(empty, file, [sword, potion]);
    expect(result.data.items).toEqual([{ uuid: "C.potion", name: "potion", type: "consumable", price: 9 }]);
    expect(result).toMatchObject({ total: 1, unmatched: 0 });
    expect(parsePriceData("x")).toBeNull();
  });
});
