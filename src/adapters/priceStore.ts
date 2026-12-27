import { MODULE_ID } from "../constants";
import { basePrice, buildBook, parsePriceData, type PriceData, type PriceSubject } from "../domain/pricing";
import type { StockEntry } from "../domain/shop";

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
