/*
 * Players write a request on their own User; the active GM reacts to the update.
 * The hook's userId tells the GM who asked, which a socket payload could not.
 */
import { MODULE_ID, t } from "../constants";
import { parseRequest, type TransferRequest } from "../domain/request";
import { execute, type ResultCode } from "../services/transferService";

const pending = new Map<string, ReturnType<typeof setTimeout>>();

export function report(code: ResultCode | "noGM"): void {
  if (code === "ok") ui.notifications.info(t("Result.ok"));
  else ui.notifications.warn(t(`Result.${code}`));
}

export async function submit(request: TransferRequest): Promise<void> {
  const gm = game.users.activeGM;
  if (!gm) return report("noGM");
  if (gm.isSelf) return report(await execute(request, game.user));
  pending.set(request.id, setTimeout(() => ui.notifications.warn(t("Result.timeout")), 10_000));
  await game.user.setFlag(MODULE_ID, "request", request);
}

interface UserChanges { flags?: Record<string, Record<string, unknown> | undefined> }

export function registerRequestHooks(): void {
  Hooks.on("updateUser", (user: FoundryUser, changes: UserChanges, _options: object, userId: string) => {
    const changed = changes.flags?.[MODULE_ID];
    if (!changed) return;

    if ("request" in changed && userId === user.id && game.users.activeGM?.isSelf) {
      // Read the whole flag: the change set only holds the keys that differ.
      const request = parseRequest(user.getFlag(MODULE_ID, "request"));
      if (!request) return;
      void execute(request, user)
        .then((code) => user.setFlag(MODULE_ID, "result", { id: request.id, code }))
        .catch((error: unknown) => console.error(`${MODULE_ID} | reply failed`, error));
    }

    if ("result" in changed && user.id === game.user.id) {
      const result = user.getFlag(MODULE_ID, "result") as { id?: string; code?: ResultCode } | undefined;
      if (!result?.id || !result.code) return;
      clearTimeout(pending.get(result.id));
      if (pending.delete(result.id)) report(result.code);
    }
  });
}
