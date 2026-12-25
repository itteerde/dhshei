/** Vaults and chests are a module actor subtype: native inventory and native ownership. */
const metadata = { isNPC: false, usesSize: false, unquantifiable: [] as string[], hasInventory: true };

export class VaultModel extends foundry.abstract.TypeDataModel {
  static DEFAULT_ICON = "icons/svg/chest.svg";

  static defineSchema() {
    const { NumberField, SchemaField } = foundry.data.fields;
    const amount = () => new NumberField({ required: true, integer: true, min: 0, initial: 0 });
    return { gold: new SchemaField({ coins: amount(), handfuls: amount(), bags: amount(), chests: amount() }) };
  }

  // The Daggerheart actor and token classes read system.metadata on every actor.
  static get metadata() { return metadata; }
  get metadata() { return metadata; }

  // The system also calls these on actor.system: for item creation, effects and rolls.
  isItemValid(source: { type: string }): boolean { return ["weapon", "armor", "consumable", "loot"].includes(source.type); }
  isItemAvailable(): boolean { return true; }
  getRollData(): this { return this; }
  resolveTrait(): null { return null; }
}
