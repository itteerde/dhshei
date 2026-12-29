import { MODULE_ID } from "../constants";
import { basePrice, buildBook, parsePriceData, type PriceData, type PriceSubject } from "../domain/pricing";
import type { StockEntry } from "../domain/shop";
import { EMPTY_TAGS, parseTagData, publicOnly, tagResolver, type TagData } from "../domain/tags";

export const PRICES_SETTING = "prices";

export const readPriceData = (): PriceData => parsePriceData(game.settings.get(MODULE_ID, PRICES_SETTING)) ?? { items: [], types: {} };
export const writePriceData = (data: PriceData): Promise<unknown> => game.settings.set(MODULE_ID, PRICES_SETTING, data);
export const readPriceBook = () => buildBook(readPriceData());

const originOf = (entry: StockEntry): string | null =>
  entry.origin ?? (entry.data?.["_stats"] as { compendiumSource?: string } | undefined)?.compendiumSource ?? null;

/** Base price of stocked items; reads the price book once. */
export function stockPricer(): (entry: StockEntry) => number | null {
  const book = readPriceBook();
  return (entry) => basePrice({ ...entry, origin: originOf(entry) } satisfies PriceSubject, book).price;
}

export const TAGS_SETTING = "tags";
export const readTagData = (): TagData => parseTagData(game.settings.get(MODULE_ID, TAGS_SETTING)) ?? EMPTY_TAGS;
export const writeTagData = (data: TagData): Promise<unknown> => game.settings.set(MODULE_ID, TAGS_SETTING, data);

/** Tags as this user may see them: players only get the public ones. */
export function visibleTags(): (subject: PriceSubject) => readonly string[] {
  const data = readTagData();
  const resolve = tagResolver(data);
  return (subject) => (game.user.isGM ? resolve(subject) : publicOnly(data, resolve(subject)));
}

export const stockOrigin = originOf;
