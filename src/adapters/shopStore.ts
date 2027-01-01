/*
 * One JournalEntry per shop, stock in a flag keyed by entry id, so an edit sends only what changed.
 * A shop is a record of references, not an actor full of items.
 */
import { DEFAULT_FUNDS, MODULE_ID } from "../constants";
import { stockOrigin } from "./priceStore";
import { readTierResolver } from "./tierStore";
import { INITIAL_DEFAULTS, isStockEntry, type Defaults, type Stock } from "../domain/shop";

export const DEFAULTS_SETTING = "shopDefaults";
export const SEARCHES_SETTING = "savedSearches";

const isShop = (doc: FoundryJournal): boolean => doc.getFlag(MODULE_ID, "shop") !== undefined;

export const listShops = (): FoundryJournal[] => [...game.journal].filter(isShop).sort((a, b) => a.name.localeCompare(b.name));
export const getShop = (id: string): FoundryJournal | null => listShops().find((s) => s.id === id) ?? null;

export function readStock(shop: FoundryJournal): Stock {
  const raw = (shop.getFlag(MODULE_ID, "shop") as { entries?: Record<string, unknown> } | undefined)?.entries ?? {};
  const tierOf = readTierResolver();
  return Object.fromEntries(Object.entries(raw)
    .filter((pair): pair is [string, Stock[string]] => isStockEntry(pair[1]))
    // Weapons and armor keep the stored tier; others get the current table or GM tier.
    .map(([id, entry]) => [id, { ...entry, tier: tierOf({ ...entry, origin: stockOrigin(entry) }) }]));
}

async function folderId(): Promise<string> {
  const existing = [...game.folders].find((f) => f.type === "JournalEntry" && f.getFlag(MODULE_ID, "shops"));
  if (existing) return existing.id;
  const folder = await CONFIG.Folder.documentClass.create({
    name: game.i18n.localize("DHSHEI.Shop.folder"), type: "JournalEntry", flags: { [MODULE_ID]: { shops: true } },
  });
  return folder.id;
}

export async function createShop(name: string, entries: Stock = {}): Promise<string> {
  const doc = await CONFIG.JournalEntry.documentClass.create({
    name, folder: await folderId(), ownership: { default: 0 }, flags: { [MODULE_ID]: { shop: { entries } } },
  });
  return doc.id;
}

export function readFunds(shop: FoundryJournal): number | null {
  const funds = (shop.getFlag(MODULE_ID, "shop") as { funds?: number | null } | undefined)?.funds;
  return funds === undefined ? DEFAULT_FUNDS : funds;
}
export const writeFunds = (shop: FoundryJournal, funds: number | null): Promise<unknown> =>
  shop.update({ [`flags.${MODULE_ID}.shop.funds`]: funds });

const path = (id: string): string => `flags.${MODULE_ID}.shop.entries.${id}`;

export async function writeEntries(shop: FoundryJournal, changed: Stock): Promise<void> {
  const update = Object.fromEntries(Object.entries(changed).map(([id, entry]) => [path(id), entry]));
  if (Object.keys(update).length) await shop.update(update);
}

export async function removeEntries(shop: FoundryJournal, ids: Iterable<string>): Promise<void> {
  const update = Object.fromEntries([...ids].map((id) => [path(id), _del]));
  if (Object.keys(update).length) await shop.update(update);
}

export function readDefaults(): Defaults {
  const raw = game.settings.get(MODULE_ID, DEFAULTS_SETTING) as Partial<Defaults> | undefined;
  return { quantities: { ...INITIAL_DEFAULTS.quantities, ...raw?.quantities } };
}
export const writeDefaults = (defaults: Defaults): Promise<unknown> => game.settings.set(MODULE_ID, DEFAULTS_SETTING, defaults);
