import { loadItemTables, readTierData, writeTierData } from "../adapters/tierStore";
import { t } from "../constants";
import { defaultLimits, type Limits } from "../domain/tiers";

const { DialogV2 } = foundry.applications.api;

/** Which roll numbers of each loot table belong to which tier. */
export async function editTableTiers(): Promise<void> {
  const tables = await loadItemTables();
  if (!tables.length) return ui.notifications.info(t("Tier.noTables"));
  const data = readTierData();
  const stored = new Map(data.limits.map((l) => [l.uuid, l.limits]));
  const esc = foundry.utils.escapeHTML;
  const content = `<p>${t("Tier.hint")}</p>` + tables.map((table, i) =>
    `<fieldset><legend>${esc(table.name)} (${esc(table.source)}, 1–${table.max})</legend>${
      (stored.get(table.uuid) ?? defaultLimits(table.max)).map((limit, k) =>
        `<label>T${k + 1} ≤ <input type="number" min="0" step="1" name="t${i}-${k}" value="${limit}"></label>`).join(" ")
    }</fieldset>`).join("");

  const limits = (await DialogV2.prompt({
    window: { title: "DHSHEI.Tier.tables" },
    classes: ["dhshei-defaults"],
    position: { width: 480, height: 600 },
    content,
    ok: {
      callback: (_e: Event, button: HTMLButtonElement) => tables.map((table, i) => ({
        uuid: table.uuid,
        limits: [0, 1, 2].map((k) => Math.max(0, Math.trunc(Number((button.form?.elements.namedItem(`t${i}-${k}`) as HTMLInputElement).value) || 0))),
      })),
    },
  })) as { uuid: string; limits: number[] }[] | null | undefined;
  if (!limits) return;
  await writeTierData({ ...data, limits: limits.map((l) => ({ uuid: l.uuid, limits: l.limits as unknown as Limits })) });
}
