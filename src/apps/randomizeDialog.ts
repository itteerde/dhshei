import { MODULE_ID, RANGES_SETTING, t } from "../constants";
import { TIER_RANGES, type Range } from "../domain/pricing";
import { fromInput, toInput, unitLabel } from "./money";

const { DialogV2 } = foundry.applications.api;
const TIERS = [1, 2, 3, 4] as const;

/** Minimum and maximum per tier; starts from the last used values, else the book's. */
export async function askRanges(count: number): Promise<Record<number, Range> | null> {
  const stored = game.settings.get(MODULE_ID, RANGES_SETTING) as Record<string, Range> | undefined;
  const field = (name: string, coins: number) => `<input type="number" min="0" step="1" name="${name}" value="${toInput(coins)}">`;
  const content = `<p>${t("Random.hint")} ${count}</p>` + TIERS.map((tier) => {
    const [min, max] = stored?.[tier] ?? TIER_RANGES[tier]!;
    return `<div class="form-group"><label>${t("Column.tier")} ${tier} (${unitLabel()})</label>${field(`min${tier}`, min)} – ${field(`max${tier}`, max)}</div>`;
  }).join("") + `<label><input type="checkbox" name="book"> ${t("Random.book")}</label>`;

  const ranges = (await DialogV2.prompt({
    window: { title: "DHSHEI.Random.title" },
    position: { width: 440 },
    content,
    ok: {
      callback: (_e: Event, button: HTMLButtonElement) => {
        const get = (name: string) => button.form?.elements.namedItem(name) as HTMLInputElement;
        if (get("book").checked) return TIER_RANGES;
        return Object.fromEntries(TIERS.map((tier) => {
          const [min, max] = [fromInput(get(`min${tier}`).value), fromInput(get(`max${tier}`).value)];
          const book = TIER_RANGES[tier]!;
          const low = min ?? book[0];
          return [tier, [low, Math.max(low, max ?? book[1])]];
        }));
      },
    },
  })) as Record<number, Range> | null | undefined;
  if (!ranges) return null;
  await game.settings.set(MODULE_ID, RANGES_SETTING, ranges);
  return ranges;
}
