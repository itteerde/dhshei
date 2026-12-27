/** A lightweight index of every weapon, armor, consumable and loot item, built from compendium indexes. */
import type { CatalogItem } from "../domain/search";

const TYPES = ["weapon", "armor", "consumable", "loot"];
const FIELDS = ["type", "system.tier", "system.burden", "system.attack.roll.trait", "system.attack.range",
  "system.attack.damage.main.type", "system.itemFeatures", "_stats.compendiumSource"];

interface RawItem { name: string; img: string; type: string; system?: Record<string, unknown>; _stats?: { compendiumSource?: string | null } }

const get = (object: unknown, path: string): unknown =>
  path.split(".").reduce<unknown>((o, k) => (typeof o === "object" && o !== null ? (o as Record<string, unknown>)[k] : undefined), object);
const text = (x: unknown): string | null => (typeof x === "string" && x ? x : null);

function toCatalog(uuid: string, raw: RawItem, source: string): CatalogItem {
  const weapon = raw.type === "weapon";
  const tiered = weapon || raw.type === "armor";
  const damage = get(raw.system, "attack.damage.main.type");
  const features = get(raw.system, "itemFeatures");
  return {
    uuid, source,
    origin: raw._stats?.compendiumSource ?? null,
    name: raw.name,
    img: raw.img,
    type: raw.type,
    tier: tiered ? Number(get(raw.system, "tier") ?? 1) : null,
    trait: weapon ? text(get(raw.system, "attack.roll.trait")) : null,
    range: weapon ? text(get(raw.system, "attack.range")) : null,
    damage: weapon && damage ? [...(damage as Iterable<string>)] : [],
    burden: weapon ? text(get(raw.system, "burden")) : null,
    features: features && typeof features === "object"
      ? Object.values(features as Record<string, { value?: string }>).flatMap((f) => (f.value ? [f.value] : []))
      : [],
  };
}

let cache: Promise<CatalogItem[]> | null = null;

async function build(): Promise<CatalogItem[]> {
  const packs = [...game.packs].filter((p) => p.documentName === "Item" && (game.user.isGM || p.visible));
  const fromPacks = await Promise.all(packs.map(async (pack) => {
    const index = await pack.getIndex({ fields: FIELDS });
    return [...index].filter((e) => TYPES.includes(e.type)).map((e) => toCatalog(e.uuid, e, pack.title));
  }));
  const world = [...game.items].filter((i) => TYPES.includes(i.type))
    .map((i) => toCatalog(i.uuid, i.toObject() as unknown as RawItem, game.i18n.localize("DHSHEI.Picker.world")));
  return [...fromPacks.flat(), ...world];
}

export function loadCatalog(): Promise<CatalogItem[]> {
  cache ??= build().catch((error: unknown) => { cache = null; throw error; });
  return cache;
}

export const clearCatalog = (): void => { cache = null; };

/** Feature and value labels come from the system's configuration. */
export function facetLabel(facet: string, value: string): string {
  const dh = CONFIG.DH;
  const table: Record<string, Record<string, { label?: string }> | undefined> = {
    trait: dh?.ACTOR.abilities, range: dh?.GENERAL.range, damage: dh?.GENERAL.damageTypes, burden: dh?.GENERAL.burden,
  };
  if (facet === "type") return game.i18n.localize(`TYPES.Item.${value}`);
  if (facet === "features") {
    const feature = dh?.ITEM.allWeaponFeatures()[value] ?? dh?.ITEM.allArmorFeatures()[value];
    return game.i18n.localize(feature?.label ?? value);
  }
  return game.i18n.localize(table[facet]?.[value]?.label ?? value);
}
