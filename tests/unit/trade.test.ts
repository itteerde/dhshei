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
  const context = { payers: ["Actor.a", "Actor.p"], wealth: { "Actor.a": 10, "Actor.p": 100 }, funds: 50 };
  const face: Who = { userName: "Anna", isGM: false, owned: new Set(["Actor.a", "Actor.p"]) };
  const other: Who = { userName: "Ben", isGM: false, owned: new Set(["Actor.b", "Actor.p"]) };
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
  const settle = (actorUuid: string): Action => ({ type: "settle", actorUuid });

  it("blocks a payout the merchant cannot afford", () => {
    expect(agreed(-60)).toEqual({ ok: false, code: "noFunds" });
  });
  it("lets only the face or the GM choose who pays, if the funds cover it", () => {
    const s = session(40);
    expect(act(s, settle("Actor.p"), other)).toMatchObject({ code: "denied" });
    expect(act(s, settle("Actor.b"), face)).toMatchObject({ code: "denied" });
    expect(act(s, settle("Actor.a"), face)).toMatchObject({ code: "notEnoughGold" });
    const done = act(s, settle("Actor.p"), face);
    expect(done.ok && settled(done.session)).toBe(true);
    expect(act(s, settle("Actor.p"), gm).ok).toBe(true);
  });
  it("lets the face choose who receives", () => {
    const done = act(session(-40), settle("Actor.a"), face);
    expect(done.ok && done.session.payer).toBe("Actor.a");
  });
});
