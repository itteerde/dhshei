/* The module's own control group, with every window behind one "$" button. */
import { createVault } from "../adapters/daggerheart";
import { MODULE_ID, t } from "../constants";
import { askName } from "./askName";
import { ItemPicker } from "./itemPicker";
import { LedgerApp } from "./ledgerApp";
import { ShopApp } from "./shopApp";
import { TradeApp } from "./tradeApp";
import { TransferApp } from "./transferApp";

interface Entry { name: string; title: string; icon: string; gmOnly: boolean; open: () => Promise<unknown> }

const ENTRIES: readonly Entry[] = [
  { name: "shops", title: "Shop.title", icon: "fa-store", gmOnly: true, open: () => ShopApp.open() },
  { name: "prices", title: "Price.title", icon: "fa-tags", gmOnly: true, open: () => ItemPicker.open(null) },
  { name: "trade", title: "Trade.title", icon: "fa-handshake", gmOnly: false, open: () => TradeApp.open() },
  { name: "transfer", title: "Transfer.title", icon: "fa-right-left", gmOnly: false, open: () => TransferApp.open() },
  {
    name: "vault", title: "Vault.create", icon: "fa-box-archive", gmOnly: true,
    open: async () => {
      const name = await askName("DHSHEI.Vault.create", "");
      if (name) await createVault(name);
    },
  },
  { name: "ledger", title: "Ledger.title", icon: "fa-book", gmOnly: true, open: () => new LedgerApp().render({ force: true }) },
];

/** A click on the "$" button itself must not open a window, whatever Foundry calls then. */
const fromGroupButton = (event: Event | undefined): boolean =>
  (event?.target as Element | null | undefined)?.closest?.("[data-control]")?.getAttribute("data-control") === MODULE_ID;

export function registerControls(): void {
  Hooks.on("getSceneControlButtons", (controls: Record<string, object>) => {
    const tools = Object.fromEntries(ENTRIES.filter((e) => game.user.isGM || !e.gmOnly).map((entry, order) => [entry.name, {
      name: entry.name, order, title: `DHSHEI.${entry.title}`, icon: `fa-solid ${entry.icon}`, button: true,
      onChange: (event?: Event) => {
        if (fromGroupButton(event)) return;
        void entry.open().catch((error: unknown) => {
          console.error(`${MODULE_ID} | ${entry.name}`, error);
          ui.notifications.error(t("Result.failed"));
        });
      },
    }]));
    controls[MODULE_ID] = {
      name: MODULE_ID, order: 100, title: "DHSHEI.Controls", icon: "fa-solid fa-dollar-sign",
      visible: true, activeTool: Object.keys(tools)[0], onChange: () => {}, tools,
    };
  });
}
