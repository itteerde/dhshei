import { isHolder, enabledDenominations, operations, readHolding, snapshot, isInventoryItem } from "../adapters/daggerheart";
import { MODULE_ID, LEDGER_LIMIT, LEDGER_SETTING } from "../constants";
import { isEntry, reverseOf, type LedgerEntry } from "../domain/ledger";
import type { TransferRequest } from "../domain/request";
import { planTransfer, type ItemSnapshot, type TransferError } from "../domain/transfer";

export type ResultCode = "ok" | TransferError | "denied" | "failed";

export function readLedger(): LedgerEntry[] {
  const raw = game.settings.get(MODULE_ID, LEDGER_SETTING);
  return Array.isArray(raw) ? raw.filter(isEntry) : [];
}

// One queue for all writes. Only the active GM runs it, so it is the single writer.
let tail: Promise<unknown> = Promise.resolve();
function queued<T>(task: () => Promise<T>): Promise<T> {
  const run = tail.then(task);
  tail = run.catch(() => undefined);
  return run;
}

async function holder(uuid: string | null): Promise<FoundryActor | null> {
  if (uuid === null) return null;
  const actor = (await fromUuid(uuid)) as FoundryActor | null;
  if (!actor || actor.documentName !== "Actor" || !isHolder(actor)) throw new Error(`Not a holding: ${uuid}`);
  return actor;
}

interface Movement {
  id: string; from: string | null; to: string | null; coins: number;
  lines: readonly { id: string; quantity: number }[];
  granted?: ItemSnapshot[];
  reverses?: string;
}

async function move(movement: Movement, user: FoundryUser): Promise<ResultCode> {
  if (readLedger().some((e) => e.id === movement.id)) return "ok"; // already executed
  if (movement.from === movement.to) return "invalid";
  const from = await holder(movement.from);
  const to = await holder(movement.to);
  if (!user.isGM && !(from?.testUserPermission(user, "OWNER") && to?.testUserPermission(user, "OWNER"))) return "denied";

  const unquantifiable = to?.system.metadata?.unquantifiable ?? [];
  let granted = movement.granted ?? [];
  if (!from && !movement.granted) {
    granted = await Promise.all(movement.lines.map(async (line) => {
      const item = (await fromUuid(line.id)) as FoundryItem | null;
      if (!item || item.documentName !== "Item" || !isInventoryItem(item)) throw new Error(`Not an inventory item: ${line.id}`);
      return snapshot(item, line.id, unquantifiable);
    }));
  }

  const plan = planTransfer({
    from: from && readHolding(from, unquantifiable),
    to: to && readHolding(to, unquantifiable),
    granted, lines: movement.lines, coins: movement.coins,
    enabled: enabledDenominations(), newId: () => foundry.utils.randomID(),
  });
  if (!plan.ok) return plan.code;

  await foundry.documents.modifyBatch([
    ...(from ? operations(from, plan.from) : []),
    ...(to ? operations(to, plan.to) : []),
  ]);

  const entry: LedgerEntry = {
    id: movement.id, at: Date.now(), userName: user.name,
    from: from && { uuid: from.uuid, name: from.name },
    to: to && { uuid: to.uuid, name: to.name },
    moved: plan.moved, coins: movement.coins, reverses: movement.reverses ?? null,
  };
  // A separate write: if it fails, the movement stands, so keep enough in the console to repair by hand.
  try {
    await game.settings.set(MODULE_ID, LEDGER_SETTING, [...readLedger(), entry].slice(-LEDGER_LIMIT));
  } catch (error) {
    console.error(`${MODULE_ID} | ledger write failed`, entry, error);
  }
  return "ok";
}

async function guarded(task: () => Promise<ResultCode>): Promise<ResultCode> {
  try {
    return await queued(task);
  } catch (error) {
    console.error(`${MODULE_ID} | transfer failed`, error);
    return "failed";
  }
}

export const execute = (request: TransferRequest, user: FoundryUser): Promise<ResultCode> =>
  guarded(() => move(request, user));

export const reverse = (entryId: string): Promise<ResultCode> =>
  guarded(async () => {
    if (!game.user.isGM) return "denied";
    const entries = readLedger();
    const entry = entries.find((e) => e.id === entryId);
    if (!entry || entries.some((e) => e.reverses === entryId)) return "invalid";
    return move({ ...reverseOf(entry), id: foundry.utils.randomID(), reverses: entryId }, game.user);
  });
