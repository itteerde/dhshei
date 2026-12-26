import { holders } from "../adapters/daggerheart";
import { MODULE_ID, TABLE_SETTING, t } from "../constants";
import { openSession, readSession } from "../services/tradeService";

const { DialogV2 } = foundry.applications.api;

/** The GM picks who takes part and who is the face. The last choice is remembered. */
export async function openTableDialog(shopId: string): Promise<void> {
  const esc = foundry.utils.escapeHTML;
  const last = game.settings.get(MODULE_ID, TABLE_SETTING) as { participants?: string[]; face?: string } | undefined;
  const actors = holders();
  const content = `<fieldset><legend>${t("Trade.participants")}</legend>${actors.map((a) =>
    `<label class="dhshei-pick"><input type="checkbox" name="p" value="${a.uuid}" ${last?.participants?.includes(a.uuid) ? "checked" : ""}> ${esc(a.name)}</label>`).join("")}</fieldset>
    <label>${t("Trade.face")}<select name="face">${actors.map((a) =>
    `<option value="${a.uuid}" ${last?.face === a.uuid ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></label>
    ${readSession() ? `<p>${t("Trade.replaces")}</p>` : ""}`;

  const choice = await DialogV2.prompt({
    window: { title: "DHSHEI.Trade.open" },
    content,
    ok: {
      callback: (_e: Event, button: HTMLButtonElement) => ({
        participants: [...(button.form?.querySelectorAll<HTMLInputElement>("input[name=p]:checked") ?? [])].map((i) => i.value),
        face: (button.form?.elements.namedItem("face") as HTMLSelectElement).value,
      }),
    },
  }) as { participants: string[]; face: string } | null;
  if (!choice) return;
  const uuids = [...new Set([...choice.participants, choice.face])].filter(Boolean);
  const participants = actors.filter((a) => uuids.includes(a.uuid)).map((a) => ({ uuid: a.uuid, name: a.name }));
  if (!participants.length) return ui.notifications.warn(t("Trade.nobody"));
  await game.settings.set(MODULE_ID, TABLE_SETTING, choice);
  await openSession(shopId, participants, choice.face);
}
