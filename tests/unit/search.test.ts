import { describe, expect, it } from "vitest";
import { emptyQuery, matchesText, search, type CatalogItem } from "../../src/domain/search";

const item = (over: Partial<CatalogItem> & { name: string }): CatalogItem =>
  ({ uuid: over.name, img: "", type: "weapon", tier: 1, source: "SRD", trait: null, range: null, damage: [], burden: null, features: [], ...over });
const items = [
  item({ name: "Longsword", trait: "agility" }),
  item({ name: "Great Axe", tier: 2, trait: "strength" }),
  item({ name: "Potion", type: "consumable", tier: null }),
];
const names = (query = emptyQuery(), stocked = new Set<string>()) => search(items, query, stocked).rows.map((i) => i.name);

describe("search", () => {
  it("matches all words and excludes with minus", () => {
    expect(matchesText("Great Axe", "axe gre")).toBe(true);
    expect(matchesText("Great Axe", "axe -great")).toBe(false);
  });
  it("treats \"no tier\" as a tier value of its own", () => {
    expect(names({ ...emptyQuery(), facets: { tier: ["1"] } })).toEqual(["Longsword"]);
    expect(names({ ...emptyQuery(), facets: { tier: ["1", "none"] } })).toEqual(["Longsword", "Potion"]);
    expect(search(items, emptyQuery(), new Set()).counts.tier.get("none")).toBe(1);
  });
  it("counts each facet against the other filters", () => {
    const { counts } = search(items, { ...emptyQuery(), facets: { trait: ["agility"] } }, new Set());
    expect([...counts.trait]).toEqual([["agility", 1], ["strength", 1]]);
    expect([...counts.type]).toEqual([["weapon", 1]]);
  });
  it("hides stocked items and sorts descending", () => {
    expect(names({ ...emptyQuery(), hideStocked: true, sort: { key: "name", ascending: false } }, new Set(["Potion"])))
      .toEqual(["Longsword", "Great Axe"]);
  });
  it("handles a large catalogue", () => {
    const many = Array.from({ length: 10_000 }, (_, i) => item({ name: `Item ${i}` }));
    expect(search(many, emptyQuery(), new Set()).rows).toHaveLength(10_000);
  });
});

describe("price filter", () => {
  const priced = [item({ name: "Free", price: 0 }), item({ name: "Unpriced", price: null }), item({ name: "Dear", price: 500 })];
  const find = (over: object) => search(priced, { ...emptyQuery(), ...over }, new Set()).rows.map((i) => i.name);
  it("tells a price of 0 from a missing price", () => {
    expect(find({ missingPrice: true })).toEqual(["Unpriced"]);
    expect(find({ priceMin: 0, priceMax: 0 })).toEqual(["Free"]);
  });
});

describe("tag filter", () => {
  const tagged = [item({ name: "Both", tags: ["a", "b"] }), item({ name: "One", tags: ["a"] }), item({ name: "None", tags: [] })];
  const find = (over: object) => search(tagged, { ...emptyQuery(), ...over }, new Set());
  it("matches any or all of the ticked tags", () => {
    expect(find({ facets: { tags: ["a", "b"] } }).rows.map((i) => i.name)).toEqual(["Both", "One"]);
    expect(find({ facets: { tags: ["a", "b"] }, tagMode: "all" }).rows.map((i) => i.name)).toEqual(["Both"]);
  });
  it("counts only reachable items in all mode, and finds untagged ones", () => {
    expect([...find({ facets: { tags: ["b"] }, tagMode: "all" }).counts.tags]).toEqual([["a", 1], ["b", 1]]);
    expect(find({ untagged: true }).rows.map((i) => i.name)).toEqual(["None"]);
  });
});
