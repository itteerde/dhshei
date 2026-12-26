import { denominationLabel, enabledDenominations } from "../adapters/daggerheart";
import { MODULE_ID, t, template } from "../constants";
import { split } from "../domain/transfer";
import { report } from "../net/requests";
import { readLedger, reverse } from "../services/transferService";

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;

export class LedgerApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-ledger`,
    classes: [MODULE_ID],
    window: { title: "DHSHEI.Ledger.title", resizable: true },
    position: { width: 640, height: 560 },
    actions: { reverse: LedgerApp.reverse },
  };
  static PARTS = { body: { template: template("ledger"), scrollable: [".dhshei-ledger"] } };

  override async _prepareContext(options: object) {
    const entries = readLedger();
    const undone = new Set(entries.map((e) => e.reverses));
    const gold = (coins: number) => {
      const purse = split(coins, enabledDenominations());
      return enabledDenominations().reverse().filter((d) => purse[d]).map((d) => `${purse[d]} ${denominationLabel(d)}`).join(", ");
    };
    return {
      ...(await super._prepareContext(options)),
      entries: entries.reverse().map((e) => ({
        id: e.id,
        when: new Date(e.at).toLocaleString(),
        user: e.userName,
        from: e.from?.name ?? t("Transfer.reward"),
        to: e.to?.name ?? t("Transfer.discard"),
        what: e.summary ?? [...e.moved.map((m) => `${m.quantity} × ${m.name}`), gold(e.coins)].filter(Boolean).join(", "),
        canReverse: !undone.has(e.id) && e.summary === undefined,
      })),
    };
  }

  static async reverse(this: LedgerApp, _event: Event, target: HTMLElement): Promise<void> {
    const sure = await DialogV2.confirm({
      window: { title: "DHSHEI.Ledger.reverse" },
      content: `<p>${t("Ledger.confirm")}</p>`,
    });
    if (!sure) return;
    report(await reverse(target.dataset["id"] ?? ""));
    await this.render();
  }
}
