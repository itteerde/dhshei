import { describe, expect, it } from "vitest";
import { applyAction, openQuote, parseAction, settled, totals, type Action, type LineInfo, type Session, type Who } from "../../src/domain/trade";

const start: Session = {
  id: "s", shopId: "j", shopName: "Smithy", face: "Actor.a", revision: 0, lines: [], quotes: [], status: "building",
  participants: [{ uuid: "Actor.a", name: "A" }, { uuid: "Actor.b", name: "B" }],
};
const gm: Who = { userName: "GM", isGM: true, owned: new Set() };
const anna: Who = { userName: "Anna", isGM: false, owned: new Set(["Actor.a"]) };
const ben: Who = { userName: "Ben", isGM: false, owned: new Set(["Actor.b"]) };
const stranger: Who = { userName: "X", isGM: false, owned: new Set() };
const info: LineInfo = { name: "Sword", img: "", fair: 30, shopPrice: 40, available: 2 };
let n = 0;

function run(session: Session, action: Action, who: Who, line: LineInfo | null = info): Session {
  const result = applyAction(session, action, who, line, () => `k${n++}`);
  if (!result.ok) throw new Error(result.code);
  return result.session;
}
const add: Action = { type: "add", side: "buy", actorUuid: "Actor.a", ref: "e1", quantity: 1 };

describe("trading table", () => {
  it("adds lines, merges them and respects stock across players", () => {
    const cart = run(run(start, add, anna), add, anna);
    expect(cart.lines).toHaveLength(1);
    expect(() => run(cart, { ...add, actorUuid: "Actor.b" }, ben)).toThrow("notEnough");
  });
  it("lets players edit only their own lines", () => {
    const cart = run(start, add, anna);
    const key = cart.lines[0]!.key;
    expect(() => run(cart, { type: "quantity", key, quantity: 0 }, ben)).toThrow("denied");
    expect(run(cart, { type: "quantity", key, quantity: 0 }, gm).lines).toEqual([]);
    expect(() => run(start, add, stranger)).toThrow("denied");
  });
  it("haggles until the other side accepts", () => {
    let s = run(start, add, anna);
    s = run(s, { type: "quote", amount: 20, revision: s.revision }, ben);
    expect(() => run(s, { type: "accept", revision: s.revision }, anna)).toThrow("denied");
    s = run(s, { type: "quote", amount: 28, revision: s.revision }, gm);
    s = run(s, { type: "accept", revision: s.revision }, anna);
    expect(s.status).toBe("agreed");
    expect(() => run(s, add, anna)).toThrow("closed");
  });
  it("voids the quote when the cart changes", () => {
    let s = run(start, add, anna);
    const old = s.revision;
    s = run(s, { type: "quote", amount: 20, revision: old }, gm);
    s = run(s, add, anna);
    expect(openQuote(s)).toBeNull();
    expect(() => run(s, { type: "accept", revision: old }, anna)).toThrow("noQuote");
  });
  it("nets fair prices of both sides", () => {
    let s = run(start, add, anna);
    s = run(s, { type: "add", side: "sell", actorUuid: "Actor.b", ref: "i1", quantity: 2 }, ben, { ...info, fair: 20 });
    expect(totals(s)).toMatchObject({ buy: 30, sell: 40, net: -10, shopBuy: 40, unpriced: 0 });
  });
  it("parses only well-formed actions", () => {
    expect(parseAction({ ...add, id: "1" })).toEqual(add);
    expect(parseAction({ type: "quote", amount: 1.5, revision: 0 })).toBeNull();
    expect(parseAction({ type: "steal" })).toBeNull();
  });
});

describe("settlement", () => {
  const context = { payers: ["Actor.a", "Actor.b"], wealth: { "Actor.a": 100, "Actor.b": 10 }, funds: 50 };
  const coins = (handfuls: number) => ({ coins: 0, handfuls, bags: 0, chests: 0 });
  const act = (s: Session, action: Action, who: Who) => applyAction(s, action, who, info, () => "k", context);
  const agreed = (amount: number) => {
    let s = run(start, add, anna);
    s = run(s, { type: "quote", amount, revision: s.revision }, gm);
    return act(s, { type: "accept", revision: s.revision }, anna);
  };
  const session = (amount: number) => {
    const result = agreed(amount);
    if (!result.ok) throw new Error(result.code);
    return result.session;
  };

  it("blocks a payout the merchant cannot afford", () => {
    expect(agreed(-60)).toEqual({ ok: false, code: "noFunds" });
  });
  it("collects confirmed payments until they match", () => {
    let s = session(40);
    const pay = (actorUuid: string, n: number): Action => ({ type: "pay", actorUuid, amounts: coins(n) });
    expect(act(s, pay("Actor.b", 1), anna)).toMatchObject({ code: "denied" });
    expect(act(s, pay("Actor.b", 2), ben)).toMatchObject({ code: "notEnoughGold" });
    expect(act(s, pay("Actor.a", 5), anna)).toMatchObject({ code: "tooMuch" });
    for (const [who, action] of [[anna, pay("Actor.a", 3)], [ben, pay("Actor.b", 1)]] as const) {
      const result = act(s, action, who);
      if (!result.ok) throw new Error(result.code);
      s = result.session;
    }
    expect(settled(s, context.payers)).toBe(true);
    expect(settled(s, ["Actor.a"])).toBe(false);
  });
  it("lets only the distributor's owner share out, exactly once", () => {
    const first = act(session(-40), { type: "distributor", actorUuid: "Actor.a" }, gm);
    if (!first.ok) throw new Error(first.code);
    const share = (n: number): Action => ({ type: "distribute", shares: { "Actor.b": coins(n) } });
    expect(act(first.session, share(4), ben)).toMatchObject({ code: "denied" });
    expect(act(first.session, share(3), anna)).toMatchObject({ code: "mismatch" });
    const done = act(first.session, share(4), anna);
    expect(done.ok && settled(done.session, context.payers)).toBe(true);
    if (done.ok) expect(act(done.session, share(4), anna)).toMatchObject({ code: "closed" });
  });
});
