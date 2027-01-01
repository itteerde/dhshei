/*
 * Tiers for items that have none of their own. Source, strongest first: the GM's choice,
 * then the position of the item in a loot roll table. Weapons and armor always keep their own tier.
 */
import type { PriceSubject } from "./pricing";

/** Upper roll of tiers 1, 2 and 3; anything higher is tier 4. */
export type Limits = readonly [number, number, number];

export interface ItemTable {
  readonly uuid: string;
  readonly name: string;
  readonly source: string;
  readonly max: number;
  readonly results: readonly { readonly roll: number; readonly itemUuid: string }[];
}

export interface OwnTier { readonly uuid: string; readonly name: string; readonly type: string; readonly tier: number }
export interface TierData {
  readonly own: readonly OwnTier[];
  readonly limits: readonly { readonly uuid: string; readonly limits: Limits }[];
}

export const EMPTY_TIERS: TierData = { own: [], limits: [] };

/** Quarters of the table: 15, 30, 45 for the usual 60 rows. The books define no mapping; adjust per table. */
export const defaultLimits = (max: number): Limits => [Math.round(max / 4), Math.round(max / 2), Math.round((max * 3) / 4)];

export const tierOfRoll = (roll: number, limits: Limits): number => 1 + limits.filter((limit) => roll > limit).length;

/** Item UUID to tier for every table; an item in several tables takes the first one. */
export function tableTiers(tables: readonly ItemTable[], data: TierData): [string, number][] {
  const limits = new Map(data.limits.map((l) => [l.uuid, l.limits]));
  const tiers = new Map<string, number>();
  for (const table of tables) {
    const own = limits.get(table.uuid) ?? defaultLimits(table.max);
    for (const { roll, itemUuid } of table.results) if (!tiers.has(itemUuid)) tiers.set(itemUuid, tierOfRoll(roll, own));
  }
  return [...tiers];
}

export const hasOwnTier = (type: string): boolean => type === "weapon" || type === "armor";
const nameKey = (type: string, name: string): string => `${type}|${name.trim().toLocaleLowerCase()}`;

export function tierResolver(data: TierData, fromTables: readonly (readonly [string, number])[]): (subject: PriceSubject) => number | null {
  const byUuid = new Map(data.own.map((o) => [o.uuid, o.tier]));
  const byName = new Map(data.own.map((o) => [nameKey(o.type, o.name), o.tier]));
  const table = new Map(fromTables);
  return (s) => {
    if (hasOwnTier(s.type)) return s.tier;
    const origin = s.origin ?? "";
    return byUuid.get(s.uuid) ?? byUuid.get(origin) ?? byName.get(nameKey(s.type, s.name)) ?? table.get(s.uuid) ?? table.get(origin) ?? null;
  };
}

/** Sets or (with null) removes the GM's tier. Weapons and armor are left alone. */
export function withOwnTier(data: TierData, subjects: readonly PriceSubject[], tier: number | null): TierData {
  const chosen = subjects.filter((s) => !hasOwnTier(s.type));
  const ids = new Set(chosen.map((s) => s.uuid));
  const names = new Set(chosen.map((s) => nameKey(s.type, s.name)));
  const kept = data.own.filter((o) => !ids.has(o.uuid) && !names.has(nameKey(o.type, o.name)));
  const added = tier === null ? [] : chosen.map(({ uuid, name, type }) => ({ uuid, name, type, tier }));
  return { ...data, own: [...kept, ...added] };
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;
const isCount = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;

export function parseTierData(x: unknown): TierData | null {
  if (!isRecord(x) || !Array.isArray(x["own"]) || !Array.isArray(x["limits"])) return null;
  return {
    own: (x["own"] as unknown[]).flatMap((o) =>
      isRecord(o) && typeof o["uuid"] === "string" && typeof o["name"] === "string" && typeof o["type"] === "string" && isCount(o["tier"])
        ? [{ uuid: o["uuid"], name: o["name"], type: o["type"], tier: o["tier"] }] : []),
    limits: (x["limits"] as unknown[]).flatMap((l) => {
      const values = isRecord(l) && Array.isArray(l["limits"]) ? (l["limits"] as unknown[]) : [];
      return isRecord(l) && typeof l["uuid"] === "string" && values.length === 3 && values.every(isCount)
        ? [{ uuid: l["uuid"], limits: values as unknown as Limits }] : [];
    }),
  };
}

/** Imported values win. */
export function mergeTiers(current: TierData, imported: TierData): TierData {
  return {
    own: [...new Map([...current.own, ...imported.own].map((o) => [o.uuid, o])).values()],
    limits: [...new Map([...current.limits, ...imported.limits].map((l) => [l.uuid, l])).values()],
  };
}
