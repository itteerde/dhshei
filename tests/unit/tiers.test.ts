import { describe, expect, it } from "vitest";
import { TIER_AVERAGES, TIER_RANGES, randomPrice } from "../../src/domain/pricing";
import { EMPTY_TIERS, defaultLimits, mergeTiers, parseTierData, tableTiers, tierOfRoll, tierResolver, withOwnTier, type ItemTable } from "../../src/domain/tiers";

const table: ItemTable = { uuid: "T", name: "Loot", source: "SRD", max: 60, results: [{ roll: 15, itemUuid: "C.a" }, { roll: 16, itemUuid: "C.b" }, { roll: 60, itemUuid: "C.c" }] };
const potion = { uuid: "C.a", name: "Potion", type: "consumable", tier: null };
const axe = { uuid: "C.c", name: "Axe", type: "weapon", tier: 1 };

describe("tiers", () => {
  it("splits a table into quarters unless limits are set", () => {
    expect(defaultLimits(60)).toEqual([15, 30, 45]);
    expect([1, 15, 16, 45, 46].map((r) => tierOfRoll(r, [15, 30, 45]))).toEqual([1, 1, 2, 3, 4]);
    expect(tableTiers([table], EMPTY_TIERS)).toEqual([["C.a", 1], ["C.b", 2], ["C.c", 4]]);
    expect(tableTiers([table], { own: [], limits: [{ uuid: "T", limits: [10, 20, 30] }] })[0]).toEqual(["C.a", 2]);
  });
  it("prefers the GM's tier, never changes weapons, follows copies", () => {
    const tiers = tableTiers([table], EMPTY_TIERS);
    expect(tierResolver(EMPTY_TIERS, tiers)({ ...potion, uuid: "Item.x", origin: "C.a" })).toBe(1);
    const data = withOwnTier(EMPTY_TIERS, [potion, axe], 3);
    expect(data.own).toHaveLength(1);
    expect(tierResolver(data, tiers)(potion)).toBe(3);
    expect(tierResolver(data, tiers)(axe)).toBe(1);
    expect(tierResolver(withOwnTier(data, [potion], null), [])(potion)).toBeNull();
  });
  it("round-trips and merges", () => {
    const data = { own: [{ uuid: "a", name: "a", type: "loot", tier: 2 }], limits: [{ uuid: "T", limits: [1, 2, 3] as const }] };
    expect(parseTierData(data)).toEqual(data);
    expect(mergeTiers(EMPTY_TIERS, data)).toEqual(data);
    expect(parseTierData(1)).toBeNull();
  });
});

describe("random prices", () => {
  it("stays inside the range on whole steps", () => {
    expect(randomPrice([10, 50], () => 0, 1)).toBe(10);
    expect(randomPrice([10, 50], () => 0.999999, 1)).toBe(50);
    expect(randomPrice([10, 50], () => 0.5, 10) % 10).toBe(0);
  });
  it("derives the default price from the book's ranges", () => {
    expect(TIER_AVERAGES).toEqual({ 1: 30, 2: 150, 3: 750, 4: 1500 });
    expect(TIER_RANGES[2]).toEqual([100, 200]);
  });
});
