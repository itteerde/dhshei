import { describe, expect, it } from "vitest";
import { DENOMINATIONS, EMPTY, pay, receive, total } from "../../src/domain/money";

const noCoins = ["handfuls", "bags", "chests"] as const;

describe("pay", () => {
  it("breaks a bag and returns change", () => {
    expect(pay({ ...EMPTY, bags: 1 }, 50, noCoins)).toEqual({ ...EMPTY, handfuls: 5 });
  });
  it("spends small units first", () => {
    expect(pay({ ...EMPTY, handfuls: 3, bags: 2 }, 30, noCoins)).toEqual({ ...EMPTY, bags: 2 });
  });
  it("refuses when too poor or change is impossible", () => {
    expect(pay({ ...EMPTY, handfuls: 1 }, 20, noCoins)).toBeNull();
    expect(pay({ ...EMPTY, handfuls: 1 }, 5, noCoins)).toBeNull();
  });
  it("keeps the total exact", () => {
    const purse = { coins: 7, handfuls: 2, bags: 0, chests: 3 };
    for (const amount of [0, 8, 27, 28, 999, 3027]) {
      expect(total(pay(purse, amount, DENOMINATIONS)!)).toBe(total(purse) - amount);
    }
  });
});

describe("receive", () => {
  it("rolls over into larger units without a chest limit", () => {
    expect(receive({ ...EMPTY, chests: 999, bags: 9, handfuls: 9 }, { ...EMPTY, handfuls: 1 }, noCoins))
      .toEqual({ ...EMPTY, chests: 1000 });
  });
});
