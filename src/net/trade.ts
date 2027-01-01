/* Players put an action on their own User; the active GM applies it. */
import { MODULE_ID, t } from "../constants";
import { parseAction, type Action } from "../domain/trade";
import { handle } from "../services/tradeService";

const report = (code: string): void => {
  if (code !== "ok") ui.notifications.warn(t(`Trade.error.${code}`));
};

export async function send(action: Action): Promise<void> {
  const gm = game.users.activeGM;
  if (!gm) return report("noGM");
  if (gm.isSelf) return report(await handle(action, game.user));
  await game.user.setFlag(MODULE_ID, "action", { ...action, id: foundry.utils.randomID() });
}

interface UserChanges { flags?: Record<string, Record<string, unknown> | undefined> }

export function registerTradeHooks(): void {
  Hooks.on("updateUser", (user: FoundryUser, changes: UserChanges, _options: object, userId: string) => {
    const changed = changes.flags?.[MODULE_ID];
    if (!changed) return;
    if ("action" in changed && userId === user.id && game.users.activeGM?.isSelf) {
      const raw = user.getFlag(MODULE_ID, "action") as { id?: string } | undefined;
      const action = parseAction(raw);
      if (!action) return;
      void handle(action, user).then(async (code) => {
        if (code !== "ok") await user.setFlag(MODULE_ID, "reply", { id: raw?.id, code });
      }).catch((error: unknown) => console.error(`${MODULE_ID} | reply failed`, error));
    }
    if ("reply" in changed && user.id === game.user.id) {
      const reply = user.getFlag(MODULE_ID, "reply") as { code?: string } | undefined;
      if (reply?.code) report(reply.code);
    }
  });
}
