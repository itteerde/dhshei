import { createVault, guardActiveParty } from "./adapters/daggerheart";
import { askName } from "./apps/askName";
import { clearCatalog } from "./adapters/catalog";
import { DEFAULTS_SETTING, SEARCHES_SETTING } from "./adapters/shopStore";
import { ItemPicker } from "./apps/itemPicker";
import { ShopApp } from "./apps/shopApp";
import { LedgerApp } from "./apps/ledgerApp";
import { TransferApp } from "./apps/transferApp";
import { VaultSheet } from "./apps/vaultSheet";
import { LEDGER_SETTING, MODULE_ID, t } from "./constants";
import { registerRequestHooks } from "./net/requests";

Hooks.once("init", () => {
  if (game.system.id !== "daggerheart") return;
  foundry.applications.apps.DocumentSheetConfig.registerSheet(CONFIG.Actor.documentClass, MODULE_ID, VaultSheet, {
    types: ["party"], makeDefault: false, label: "DHSHEI.Vault.sheet",
  });
  game.settings.register(MODULE_ID, LEDGER_SETTING, { scope: "world", config: false, type: Array, default: [] });
  game.settings.register(MODULE_ID, DEFAULTS_SETTING, { scope: "world", config: false, type: Object, default: {} });
  game.settings.register(MODULE_ID, SEARCHES_SETTING, { scope: "world", config: false, type: Array, default: [] });
  registerRequestHooks();

  const guard = () => void guardActiveParty().catch((error: unknown) => console.error(`${MODULE_ID} | active party`, error));
  Hooks.once("ready", guard);
  for (const hook of ["createSetting", "updateSetting"]) {
    Hooks.on(hook, (setting: { key: string }) => { if (setting.key === "daggerheart.ActiveParty") guard(); });
  }

  for (const hook of ["createJournalEntry", "updateJournalEntry", "deleteJournalEntry"]) Hooks.on(hook, () => ShopApp.refresh());
  // World items are part of the search index; compendium edits need the reload button.
  for (const hook of ["createItem", "updateItem", "deleteItem"]) {
    Hooks.on(hook, (item: { parent?: unknown }) => {
      if (item.parent) return;
      clearCatalog();
      ItemPicker.refresh();
    });
  }

  Hooks.on("renderActorDirectory", (_app: unknown, html: HTMLElement) => {
    if (html.querySelector(".dhshei-directory")) return;
    const bar = html.ownerDocument.createElement("div");
    bar.className = "dhshei-directory";
    const add = (label: string, open: () => Promise<unknown>) => {
      const button = html.ownerDocument.createElement("button");
      button.type = "button";
      button.textContent = t(label);
      button.addEventListener("click", () => void open());
      bar.append(button);
    };
    add("Transfer.title", () => TransferApp.open());
    if (game.user.isGM) add("Vault.create", async () => {
      const name = await askName("DHSHEI.Vault.create", "");
      if (name) await createVault(name);
    });
    if (game.user.isGM) add("Shop.title", () => ShopApp.open());
    if (game.user.isGM) add("Ledger.title", () => new LedgerApp().render({ force: true }));
    html.querySelector(".directory-header")?.append(bar);
  });
});
