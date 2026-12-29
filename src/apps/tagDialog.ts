import { readTagData, writeTagData } from "../adapters/priceStore";
import { t } from "../constants";
import { renameTag, setPublic } from "../domain/tags";

const { DialogV2 } = foundry.applications.api;

/** Rename, merge, delete and publish tags. */
export async function manageTags(): Promise<void> {
  const data = readTagData();
  if (!data.defs.length) return ui.notifications.info(t("Tag.none"));
  const esc = foundry.utils.escapeHTML;
  const defs = [...data.defs].sort((a, b) => a.name.localeCompare(b.name));
  const rows = (await DialogV2.prompt({
    window: { title: "DHSHEI.Tag.manage" },
    classes: ["dhshei-defaults"],
    position: { width: 420 },
    content: `<p>${t("Tag.hint")}</p>` + defs.map((d, i) =>
      `<div class="form-group"><input type="text" name="n${i}" value="${esc(d.name)}" aria-label="${t("Tag.name")}">
       <label><input type="checkbox" name="p${i}" ${d.public ? "checked" : ""}> ${t("Tag.public")}</label></div>`).join(""),
    ok: {
      callback: (_e: Event, button: HTMLButtonElement) => defs.map((d, i) => ({
        from: d.name,
        to: (button.form?.elements.namedItem(`n${i}`) as HTMLInputElement).value.trim(),
        public: (button.form?.elements.namedItem(`p${i}`) as HTMLInputElement).checked,
      })),
    },
  })) as { from: string; to: string; public: boolean }[] | null | undefined;
  if (!rows) return;
  let next = data;
  for (const row of rows) {
    next = setPublic(next, row.from, row.public);
    if (row.to !== row.from) next = renameTag(next, row.from, row.to);
  }
  await writeTagData(next);
}
