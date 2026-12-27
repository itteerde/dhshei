/** Export and import of the world's price list. */
import { loadCatalog } from "../adapters/catalog";
import { readPriceData, writePriceData } from "../adapters/priceStore";
import { MODULE_ID, t } from "../constants";
import { mergePrices, parsePriceData } from "../domain/pricing";

const { DialogV2 } = foundry.applications.api;

export function exportPrices(doc: Document): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(readPriceData(), null, 2)], { type: "application/json" }));
  const link = doc.createElement("a");
  link.href = url;
  link.download = `${MODULE_ID}-prices.json`;
  link.click();
  URL.revokeObjectURL(url);
}

export async function importPrices(): Promise<void> {
  const file = (await DialogV2.prompt({
    window: { title: "DHSHEI.Price.import" },
    content: `<p>${t("Price.importHint")}</p><input type="file" name="file" accept=".json,application/json">`,
    ok: { callback: (_e: Event, button: HTMLButtonElement) => (button.form?.elements.namedItem("file") as HTMLInputElement).files?.[0] },
  })) as File | null | undefined;
  if (!file) return;
  let data = null;
  try {
    data = parsePriceData(JSON.parse(await file.text()));
  } catch (error) {
    console.warn(`${MODULE_ID} | price import`, error);
  }
  if (!data) return ui.notifications.warn(t("Price.badFile"));
  const result = mergePrices(readPriceData(), data, await loadCatalog());
  await writePriceData(result.data);
  ui.notifications.info(`${result.total} ${t("Price.imported")} ${result.unmatched} ${t("Price.unmatched")}`);
}
