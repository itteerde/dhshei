/*
 * The GM's own tags. Kept in world data, not on the items: compendium items are locked
 * and nothing is left on documents when the module goes. Resolved like prices: id, original, name.
 */
import type { PriceSubject } from "./pricing";

export interface TagDef { readonly name: string; readonly public: boolean }
export interface TagEntry { readonly uuid: string; readonly name: string; readonly type: string; readonly tags: readonly string[] }
export interface TagData { readonly defs: readonly TagDef[]; readonly items: readonly TagEntry[] }

export const EMPTY_TAGS: TagData = { defs: [], items: [] };

const nameKey = (type: string, name: string): string => `${type}|${name.trim().toLocaleLowerCase()}`;
/** Tags differ by more than case; the first spelling wins. */
const unique = (names: readonly string[]): string[] => {
  const seen = new Map<string, string>();
  for (const raw of names) {
    const name = raw.trim();
    if (name && !seen.has(name.toLocaleLowerCase())) seen.set(name.toLocaleLowerCase(), name);
  }
  return [...seen.values()];
};
const same = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

export function tagResolver(data: TagData): (subject: PriceSubject) => readonly string[] {
  const byUuid = new Map(data.items.map((e) => [e.uuid, e.tags]));
  const byName = new Map(data.items.map((e) => [nameKey(e.type, e.name), e.tags]));
  return (s) => byUuid.get(s.uuid) ?? (s.origin ? byUuid.get(s.origin) : undefined) ?? byName.get(nameKey(s.type, s.name)) ?? [];
}

function edit(data: TagData, subjects: readonly PriceSubject[], change: (tags: readonly string[]) => string[]): TagData {
  const resolve = tagResolver(data);
  const items = new Map(data.items.map((e) => [e.uuid, e]));
  for (const s of subjects) {
    const tags = change(resolve(s));
    items.set(s.uuid, { uuid: s.uuid, name: s.name, type: s.type, tags });
  }
  // An empty entry stays only if the item would otherwise inherit tags again (from original or name).
  for (const s of subjects) {
    const entry = items.get(s.uuid);
    if (!entry || entry.tags.length) continue;
    const others = [...items.values()].filter((e) => e !== entry);
    if (!tagResolver({ defs: data.defs, items: others })(s).length) items.delete(s.uuid);
  }
  return { defs: data.defs, items: [...items.values()] };
}

/** Drops empty entries, unless they are needed to stop inheriting from another entry. */
function tidy(data: TagData, candidates: ReadonlySet<string>): TagData {
  const items = data.items.filter((entry) => {
    if (entry.tags.length || !candidates.has(entry.uuid)) return true;
    const others = data.items.filter((e) => e !== entry);
    return others.some((e) => e.tags.length && nameKey(e.type, e.name) === nameKey(entry.type, entry.name));
  });
  return { defs: data.defs, items };
}

export function addTags(data: TagData, subjects: readonly PriceSubject[], names: readonly string[]): TagData {
  // Use the existing spelling of known tags.
  const wanted = unique(names).map((n) => data.defs.find((d) => same(d.name, n))?.name ?? n);
  const defs = [...data.defs, ...wanted.filter((n) => !data.defs.some((d) => same(d.name, n))).map((name) => ({ name, public: false }))];
  return edit({ ...data, defs }, subjects, (tags) => unique([...tags, ...wanted]));
}

export const removeTags = (data: TagData, subjects: readonly PriceSubject[], names: readonly string[]): TagData =>
  edit(data, subjects, (tags) => tags.filter((t) => !names.some((n) => same(n, t))));

/** Renaming onto an existing tag merges the two. An empty new name deletes the tag. */
export function renameTag(data: TagData, from: string, to: string): TagData {
  const target = data.defs.find((d) => same(d.name, to) && !same(d.name, from))?.name ?? to.trim();
  const source = data.defs.find((d) => same(d.name, from));
  if (!source) return data;
  const defs = data.defs.filter((d) => !same(d.name, from));
  if (target && !defs.some((d) => same(d.name, target))) defs.push({ name: target, public: source.public });
  const items = data.items.map((e) => ({ ...e, tags: unique(e.tags.map((t) => (same(t, from) ? target : t))) }));
  return tidy({ defs, items }, new Set(items.map((e) => e.uuid)));
}

export const setPublic = (data: TagData, name: string, isPublic: boolean): TagData =>
  ({ ...data, defs: data.defs.map((d) => (same(d.name, name) ? { ...d, public: isPublic } : d)) });

/** What players may see. */
export const publicOnly = (data: TagData, tags: readonly string[]): string[] =>
  tags.filter((t) => data.defs.some((d) => d.public && same(d.name, t)));

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;

export function parseTagData(x: unknown): TagData | null {
  if (!isRecord(x) || !Array.isArray(x["defs"]) || !Array.isArray(x["items"])) return null;
  return {
    defs: (x["defs"] as unknown[]).flatMap((d) => (isRecord(d) && typeof d["name"] === "string" ? [{ name: d["name"], public: d["public"] === true }] : [])),
    items: (x["items"] as unknown[]).flatMap((e) =>
      isRecord(e) && typeof e["uuid"] === "string" && typeof e["name"] === "string" && typeof e["type"] === "string" && Array.isArray(e["tags"])
        ? [{ uuid: e["uuid"], name: e["name"], type: e["type"], tags: unique(e["tags"].filter((t): t is string => typeof t === "string")) }]
        : []),
  };
}

/** Import adds tags; it never removes yours. */
export function mergeTags(current: TagData, imported: TagData, catalog: readonly PriceSubject[]): TagData {
  const ids = new Set(catalog.map((c) => c.uuid));
  const byName = new Map(catalog.map((c) => [nameKey(c.type, c.name), c.uuid]));
  const defs = new Map([...imported.defs, ...current.defs].map((d) => [d.name.toLocaleLowerCase(), d]));
  const items = new Map(current.items.map((e) => [e.uuid, e]));
  for (const entry of imported.items) {
    const uuid = ids.has(entry.uuid) ? entry.uuid : (byName.get(nameKey(entry.type, entry.name)) ?? entry.uuid);
    items.set(uuid, { ...entry, uuid, tags: unique([...(items.get(uuid)?.tags ?? []), ...entry.tags]) });
  }
  return { defs: [...defs.values()], items: [...items.values()] };
}
