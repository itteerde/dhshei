/** Export and import of the world's price list. */
import { loadCatalog } from "../adapters/catalog";
import { readPriceData, readTagData, writePriceData, writeTagData } from "../adapters/priceStore";
import { MODULE_ID, t } from "../constants";
import { mergePrices, parsePriceData } from "../domain/pricing";
import { mergeTags, parseTagData } from "../domain/tags";
import { readTierData, writeTierData } from "../adapters/tierStore";
import { mergeTiers, parseTierData } from "../domain/tiers";

const { DialogV2 } = foundry.applications.api;

export function exportPrices(doc: Document): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ ...readPriceData(), tags: readTagData(), tiers: readTierData() }, null, 2)], { type: "application/json" }));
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
  let tags = null;
  let tiers = null;
  try {
    const raw = JSON.parse(await file.text()) as { tags?: unknown; tiers?: unknown };
    data = parsePriceData(raw);
    tags = parseTagData(raw.tags);
    tiers = parseTierData(raw.tiers);
  } catch (error) {
    console.warn(`${MODULE_ID} | price import`, error);
  }
  if (!data) return ui.notifications.warn(t("Price.badFile"));
  const result = mergePrices(readPriceData(), data, await loadCatalog());
  await writePriceData(result.data);
  if (tiers) await writeTierData(mergeTiers(readTierData(), tiers));
  if (tags) await writeTagData(mergeTags(readTagData(), tags, await loadCatalog()));
  ui.notifications.info(`${result.total} ${t("Price.imported")} ${result.unmatched} ${t("Price.unmatched")}`);
}
