/*
 * The GM's client reads the roll tables and publishes item tiers in a world setting,
 * so every client computes the same prices without needing access to the tables.
 */
import { MODULE_ID } from "../constants";
import { EMPTY_TIERS, parseTierData, tableTiers, tierResolver, type ItemTable, type TierData } from "../domain/tiers";

export const TIERS_SETTING = "tiers";
export const TABLE_TIERS_SETTING = "tableTiers";

export const readTierData = (): TierData => parseTierData(game.settings.get(MODULE_ID, TIERS_SETTING)) ?? EMPTY_TIERS;

export function readTierResolver() {
  const published = game.settings.get(MODULE_ID, TABLE_TIERS_SETTING);
  return tierResolver(readTierData(), Array.isArray(published) ? (published as [string, number][]) : []);
}

/** Every roll table that lists items. */
export async function loadItemTables(): Promise<ItemTable[]> {
  const found: [string, FoundryRollTable][] = [];
  for (const pack of game.packs) {
    if (pack.documentName !== "RollTable") continue;
    for (const table of await pack.getDocuments()) found.push([pack.title, table]);
  }
  for (const table of game.tables) found.push([game.i18n.localize("DHSHEI.Picker.world"), table]);
  return found.flatMap(([source, table]) => {
    const rows = [...table.results];
    const results = rows.flatMap((r) => (r.documentUuid?.includes("Item.") ? [{ roll: r.range[0], itemUuid: r.documentUuid }] : []));
    return results.length ? [{ uuid: table.uuid, name: table.name, source, results, max: Math.max(...rows.map((r) => r.range[1])) }] : [];
  });
}

async function publish(): Promise<void> {
  const tiers = tableTiers(await loadItemTables(), readTierData());
  if (JSON.stringify(tiers) !== JSON.stringify(game.settings.get(MODULE_ID, TABLE_TIERS_SETTING))) {
    await game.settings.set(MODULE_ID, TABLE_TIERS_SETTING, tiers);
  }
}

export async function rebuildTableTiers(): Promise<void> {
  if (!game.users.activeGM?.isSelf) return;
  await publish().catch((error: unknown) => console.error(`${MODULE_ID} | roll tables`, error));
}

export async function writeTierData(data: TierData): Promise<void> {
  await game.settings.set(MODULE_ID, TIERS_SETTING, data);
  await rebuildTableTiers();
}
