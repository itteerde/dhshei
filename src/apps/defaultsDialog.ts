import { facetLabel } from "../adapters/catalog";
import { readDefaults, writeDefaults } from "../adapters/shopStore";
import { t } from "../constants";
import { readPriceData, writePriceData } from "../adapters/priceStore";
import { QUANTITY_KEYS } from "../domain/shop";
import { fromInput, handfulLabel, toInput } from "./money";

const { DialogV2 } = foundry.applications.api;

const title = (type: string): string => facetLabel("type", type);
/** Weapons and armor have tier prices; only these need a type default. */
const UNTIERED = ["consumable", "loot"] as const;

/** The GM's own price table and bulk-add quantities. */
export async function editDefaults(): Promise<boolean> {
  const current = readDefaults();
  const prices = readPriceData();
  const field = (name: string, label: string, value: string, step: string) =>
    `<div class="form-group"><label>${label}</label><input type="number" min="0" step="${step}" name="${name}" value="${value}"></div>`;
  const content = `<h4>${t("Defaults.prices")} (${handfulLabel()})</h4>`
    + UNTIERED.map((k) => field(`p.${k}`, title(k), toInput(prices.types[k] ?? null), "0.1")).join("")
    + `<h4>${t("Defaults.quantities")}</h4>`
    + QUANTITY_KEYS.map((k) => field(`q.${k}`, title(k), String(current.quantities[k] ?? 1), "1")).join("");

  const result = await DialogV2.prompt({
    window: { title: "DHSHEI.Defaults.title" },
    position: { width: 420, height: 600 },
    classes: ["dhshei-defaults"],
    content,
    ok: {
      callback: (_e: Event, button: HTMLButtonElement) => {
        const value = (name: string) => (button.form?.elements.namedItem(name) as HTMLInputElement | null)?.value ?? "";
        return {
          types: Object.fromEntries(UNTIERED.map((k) => [k, fromInput(value(`p.${k}`))])),
          quantities: Object.fromEntries(QUANTITY_KEYS.map((k) => [k, Math.max(0, Math.trunc(Number(value(`q.${k}`)) || 0))])),
        };
      },
    },
  });
  if (!result) return false;
  const { types, quantities } = result as { types: Record<string, number | null>; quantities: Record<string, number> };
  await writeDefaults({ quantities });
  await writePriceData({ ...prices, types });
  return true;
}
