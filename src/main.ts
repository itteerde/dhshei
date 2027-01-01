import { guardActiveParty } from "./adapters/daggerheart";
import { PRICES_SETTING, TAGS_SETTING } from "./adapters/priceStore";
import { TABLE_TIERS_SETTING, TIERS_SETTING, rebuildTableTiers } from "./adapters/tierStore";
import { clearCatalog } from "./adapters/catalog";
import { DEFAULTS_SETTING, SEARCHES_SETTING } from "./adapters/shopStore";
import { ItemPicker } from "./apps/itemPicker";
import { registerControls } from "./apps/controls";
import { ShopApp } from "./apps/shopApp";
import { TradeApp } from "./apps/tradeApp";
import { registerTradeHooks } from "./net/trade";
import { VaultSheet } from "./apps/vaultSheet";
import { LEDGER_SETTING, MODULE_ID, RANGES_SETTING, SESSION_SETTING, TABLE_SETTING, template } from "./constants";
import { registerRequestHooks } from "./net/requests";

Hooks.once("init", () => {
  if (game.system.id !== "daggerheart") return;
  foundry.applications.apps.DocumentSheetConfig.registerSheet(CONFIG.Actor.documentClass, MODULE_ID, VaultSheet, {
    types: ["party"], makeDefault: false, label: "DHSHEI.Vault.sheet",
  });
  game.settings.register(MODULE_ID, LEDGER_SETTING, { scope: "world", config: false, type: Array, default: [] });
  game.settings.register(MODULE_ID, DEFAULTS_SETTING, { scope: "world", config: false, type: Object, default: {} });
  game.settings.register(MODULE_ID, SEARCHES_SETTING, { scope: "world", config: false, type: Array, default: [] });
  game.settings.register(MODULE_ID, SESSION_SETTING, { scope: "world", config: false, type: Object, default: {} });
  game.settings.register(MODULE_ID, TABLE_SETTING, { scope: "world", config: false, type: Object, default: {} });
  game.settings.register(MODULE_ID, RANGES_SETTING, { scope: "world", config: false, type: Object, default: {} });
  game.settings.register(MODULE_ID, TIERS_SETTING, { scope: "world", config: false, type: Object, default: {} });
  game.settings.register(MODULE_ID, TABLE_TIERS_SETTING, { scope: "world", config: false, type: Array, default: [] });
  Hooks.once("ready", () => void rebuildTableTiers());
  for (const hook of ["createRollTable", "updateRollTable", "deleteRollTable", "createTableResult", "updateTableResult", "deleteTableResult"]) {
    Hooks.on(hook, () => void rebuildTableTiers());
  }
  game.settings.register(MODULE_ID, PRICES_SETTING, { scope: "world", config: false, type: Object, default: {} });
  game.settings.register(MODULE_ID, TAGS_SETTING, { scope: "world", config: false, type: Object, default: {} });
  void foundry.applications.handlebars.loadTemplates([template("browser-facets"), template("browser-chips")]);
  registerRequestHooks();

  for (const hook of ["createSetting", "updateSetting"]) {
    Hooks.on(hook, (setting: { key: string }) => {
      const relevant = [PRICES_SETTING, TAGS_SETTING, TIERS_SETTING, TABLE_TIERS_SETTING].map((k) => `${MODULE_ID}.${k}`);
      if (!relevant.includes(setting.key)) return;
      ShopApp.refresh();
      TradeApp.refresh();
      // Also when no shop window is open, e.g. while only maintaining prices.
      ItemPicker.refresh();
    });
  }
  registerTradeHooks();

  Hooks.once("ready", () => TradeApp.refresh());
  for (const hook of ["createSetting", "updateSetting"]) {
    Hooks.on(hook, (setting: { key: string }) => { if (setting.key === `${MODULE_ID}.${SESSION_SETTING}`) TradeApp.refresh(); });
  }
  // Stock and inventories shown at the table must stay current.
  for (const hook of ["updateJournalEntry", "updateActor", "createItem", "updateItem", "deleteItem"]) {
    Hooks.on(hook, () => TradeApp.refresh());
  }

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

  registerControls();
});
