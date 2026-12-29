import { describe, expect, it } from "vitest";
import { EMPTY_TAGS, addTags, mergeTags, parseTagData, publicOnly, removeTags, renameTag, setPublic, tagResolver } from "../../src/domain/tags";

const rope = { uuid: "C.rope", name: "Rope", type: "loot", tier: null };
const copy = { ...rope, uuid: "Item.copy", origin: "C.rope" };
const tagged = addTags(EMPTY_TAGS, [rope], ["Sea", "sea", " Camp "]);

describe("tags", () => {
  it("adds each tag once, private by default", () => {
    expect(tagResolver(tagged)(rope)).toEqual(["Sea", "Camp"]);
    expect(publicOnly(tagged, ["Sea", "Camp"])).toEqual([]);
    expect(publicOnly(setPublic(tagged, "sea", true), ["Sea", "Camp"])).toEqual(["Sea"]);
  });
  it("lets a copy inherit and then differ", () => {
    expect(tagResolver(tagged)(copy)).toEqual(["Sea", "Camp"]);
    const stripped = removeTags(tagged, [copy], ["Sea", "Camp"]);
    expect(tagResolver(stripped)(copy)).toEqual([]);
    expect(tagResolver(stripped)(rope)).toEqual(["Sea", "Camp"]);
  });
  it("removes empty entries", () => {
    expect(removeTags(tagged, [rope], ["sea", "camp"]).items).toEqual([]);
  });
  it("renames, merges and deletes", () => {
    expect(tagResolver(renameTag(tagged, "Camp", "Sea"))(rope)).toEqual(["Sea"]);
    expect(renameTag(tagged, "Camp", "Sea").defs).toHaveLength(1);
    expect(tagResolver(renameTag(tagged, "Camp", ""))(rope)).toEqual(["Sea"]);
  });
  it("imports by name without removing existing tags", () => {
    const file = parseTagData({ defs: [{ name: "Port" }], items: [{ uuid: "x", name: "rope", type: "loot", tags: ["Port"] }] })!;
    expect(tagResolver(mergeTags(tagged, file, [rope]))(rope)).toEqual(["Sea", "Camp", "Port"]);
    expect(parseTagData({})).toBeNull();
  });
});
