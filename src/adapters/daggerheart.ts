/** The only file that reads or writes `system.*`. Paths checked against Daggerheart 2.14.1. */
import { MODULE_ID, VAULT_FLAG, VAULT_SHEET } from "../constants";
import { DENOMINATIONS, type Denomination, type Purse } from "../domain/money";
import type { Holding, ItemSnapshot, SidePlan } from "../domain/transfer";

const HOLDER_TYPES = ["character", "party"];
const INVENTORY_TYPES = ["weapon", "armor", "consumable", "loot"];

export const isHolder = (actor: FoundryActor): boolean => !actor.isToken && HOLDER_TYPES.includes(actor.type);
export const isVault = (actor: FoundryActor): boolean => actor.type === "party" && actor.getFlag(MODULE_ID, VAULT_FLAG) === true;

const VAULT_ICON = "icons/svg/chest.svg";

/** A vault is a party actor, so without this module it stays a normal party with its items and gold. */
export const createVault = (name: string): Promise<unknown> =>
  CONFIG.Actor.documentClass.create({
    name, type: "party", img: VAULT_ICON, ownership: { default: 0 }, prototypeToken: { texture: { src: VAULT_ICON } },
    flags: { [MODULE_ID]: { [VAULT_FLAG]: true }, core: { sheetClass: VAULT_SHEET } },
  });

let lastRealParty = "";

/** The system makes a new party the active one if there is none. A vault must never be it. */
export async function guardActiveParty(): Promise<void> {
  const current = game.settings.get("daggerheart", "ActiveParty");
  const actor = typeof current === "string" ? game.actors.get(current) : undefined;
  if (!actor) return;
  if (!isVault(actor)) lastRealParty = actor.id;
  else if (game.users.activeGM?.isSelf) {
    const previous = game.actors.get(lastRealParty);
    await game.settings.set("daggerheart", "ActiveParty", previous ? previous.id : "");
  }
}

/** The system's active party, as a UUID. */
export function activePartyUuid(): string | null {
  const id = game.settings.get("daggerheart", "ActiveParty");
  const actor = typeof id === "string" ? game.actors.get(id) : undefined;
  return actor && !isVault(actor) ? actor.uuid : null;
}

/** Who can pay for, or receive from, a deal. */
export const payerUuids = (face: string): string[] => [...new Set([face, activePartyUuid()].filter((u): u is string => !!u))];

export const holders = (): FoundryActor[] => [...game.actors].filter(isHolder);
export const inventory = (actor: FoundryActor): FoundryItem[] => [...actor.items].filter((i) => INVENTORY_TYPES.includes(i.type));
export const isInventoryItem = (item: FoundryItem): boolean => INVENTORY_TYPES.includes(item.type);

/** Only weapons and armor have a tier. */
export const itemTier = (item: FoundryItem): number | null =>
  item.type === "weapon" || item.type === "armor" ? Number((item.system as { tier?: number }).tier ?? 1) : null;

export function enabledDenominations(): Denomination[] {
  return DENOMINATIONS.filter((d) => game.system.settings.homebrew.currency[d]?.enabled);
}

export const denominationLabel = (d: Denomination): string =>
  game.i18n.localize(game.system.settings.homebrew.currency[d]?.label ?? d);

export function readPurse(actor: FoundryActor): Purse {
  const gold = actor.system.gold as Partial<Record<Denomination, unknown>> | undefined;
  const purse = {} as Record<Denomination, number>;
  for (const d of DENOMINATIONS) {
    const value = gold?.[d];
    // Fail loudly: a missing path must never be written back as 0.
    if (!Number.isInteger(value)) throw new Error(`${MODULE_ID}: no system.gold.${d} on ${actor.uuid}`);
    purse[d] = value as number;
  }
  return purse;
}

const stable = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v);

export function snapshot(item: FoundryItem, id: string, unquantifiable: readonly string[]): ItemSnapshot {
  const data = item.toObject();
  delete data["_id"];
  delete data["folder"];
  delete data["ownership"];
  const system = { ...(data["system"] as Record<string, unknown>) };
  delete system["quantity"];
  if ("equipped" in system) system["equipped"] = false;
  data["system"] = system;
  const stackKey = unquantifiable.includes(item.type)
    ? null
    : stable({ name: item.name, type: item.type, img: item.img, system });
  return { id, name: item.name, quantity: item.system.quantity ?? 1, stackKey, data };
}

export function readHolding(actor: FoundryActor, unquantifiable: readonly string[]): Holding {
  return { purse: readPurse(actor), items: inventory(actor).map((i) => snapshot(i, i.id, unquantifiable)) };
}

export function operations(actor: FoundryActor, plan: SidePlan): object[] {
  const ops: object[] = [];
  const base = { documentName: "Item", parent: actor };
  if (plan.create.length) {
    const data = plan.create.map((c) => ({
      ...c.data, _id: c.id, system: { ...(c.data["system"] as object), quantity: c.quantity },
    }));
    ops.push({ ...base, action: "create", data, keepId: true });
  }
  if (plan.update.length) {
    ops.push({ ...base, action: "update", updates: plan.update.map((u) => ({ _id: u.id, "system.quantity": u.quantity })) });
  }
  if (plan.remove.length) ops.push({ ...base, action: "delete", ids: plan.remove });
  if (plan.purse) {
    ops.push({ action: "update", documentName: "Actor", updates: [{ _id: actor.id, "system.gold": plan.purse }] });
  }
  return ops;
}
