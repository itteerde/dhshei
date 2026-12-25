import { denominationLabel, enabledDenominations, inventory, readPurse } from "../adapters/daggerheart";
import { MODULE_ID, template } from "../constants";
import { TransferApp } from "./transferApp";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;

export class VaultSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: [MODULE_ID],
    window: { resizable: true },
    position: { width: 420, height: 500 },
    form: { submitOnChange: true },
    actions: { deposit: VaultSheet.deposit, withdraw: VaultSheet.withdraw },
  };
  static PARTS = { body: { template: template("vault"), scrollable: [".dhshei-items"] } };

  override async _prepareContext(options: object) {
    const purse = readPurse(this.actor);
    return {
      ...(await super._prepareContext(options)),
      actor: this.actor,
      gold: enabledDenominations().reverse().map((d) => ({ label: denominationLabel(d), value: purse[d] })),
      items: inventory(this.actor).map((i) => ({ name: i.name, img: i.img, quantity: i.system.quantity ?? 1 })),
    };
  }

  /** Dropped items go through the transfer window, so nothing bypasses the ledger. */
  async _onDropItem(_event: DragEvent, item: FoundryItem & { actor?: FoundryActor | null }): Promise<null> {
    const source = item.actor;
    if (source?.uuid === this.actor.uuid) return null;
    if (source) await TransferApp.open({ from: source.uuid, to: this.actor.uuid });
    else if (game.user.isGM) await TransferApp.open({ from: null, to: this.actor.uuid, itemUuid: item.uuid });
    return null;
  }

  static async deposit(this: VaultSheet): Promise<void> {
    await TransferApp.open({ to: this.actor.uuid });
  }

  static async withdraw(this: VaultSheet): Promise<void> {
    await TransferApp.open({ from: this.actor.uuid });
  }
}
