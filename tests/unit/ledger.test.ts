import { describe, expect, it } from "vitest";
import { isEntry, reverseOf, type LedgerEntry } from "../../src/domain/ledger";

const base: LedgerEntry = { id: "1", at: 0, userName: "GM", from: null, to: { uuid: "Actor.v", name: "Vault" }, coins: 10, reverses: null, moved: [] };

describe("reverseOf", () => {
  it("takes back a reward, combining merged stacks", () => {
    const moved = [{ name: "a", quantity: 1, targetId: "t", data: {} }, { name: "b", quantity: 2, targetId: "t", data: {} }];
    expect(reverseOf({ ...base, moved })).toMatchObject({ from: "Actor.v", to: null, lines: [{ id: "t", quantity: 3 }], coins: 10 });
  });
  it("recreates discarded items", () => {
    const entry = { ...base, from: base.to, to: null, moved: [{ name: "a", quantity: 2, targetId: null, data: { name: "a" } }] };
    expect(reverseOf(entry)).toMatchObject({ from: null, to: "Actor.v", granted: [{ quantity: 2, data: { name: "a" } }] });
  });
  it("validates stored entries", () => {
    expect(isEntry(base)).toBe(true);
    expect(isEntry({ id: 1 })).toBe(false);
  });
});
