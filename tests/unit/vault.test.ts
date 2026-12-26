import { beforeEach, describe, expect, it, vi } from "vitest";
import { guardActiveParty } from "../../src/adapters/daggerheart";

const actor = (id: string, vault: boolean) => ({ id, type: "party", getFlag: () => (vault ? true : undefined) });
const actors = new Map([["real", actor("real", false)], ["chest", actor("chest", true)]]);
let active = "";
const set = vi.fn(async (_ns: string, _key: string, value: string) => { active = value; });

beforeEach(() => {
  set.mockClear();
  vi.stubGlobal("game", { actors, users: { activeGM: { isSelf: true } }, settings: { get: () => active, set } });
});

describe("guardActiveParty", () => {
  it("removes a vault and restores the previous party", async () => {
    active = "chest";
    await guardActiveParty();
    expect(active).toBe("");
    active = "real";
    await guardActiveParty();
    active = "chest";
    await guardActiveParty();
    expect(active).toBe("real");
  });
  it("leaves a real party alone", async () => {
    active = "real";
    await guardActiveParty();
    expect(set).not.toHaveBeenCalled();
  });
});
