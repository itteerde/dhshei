export const MODULE_ID = "dhshei";
/** Marks a system party actor as a vault or chest. No own document types: they would break when the module is gone. */
export const VAULT_FLAG = "vault";
/** Foundry's sheet id: scope and class name of VaultSheet. */
export const VAULT_SHEET = `${MODULE_ID}.VaultSheet`;
export const LEDGER_SETTING = "ledger";
export const LEDGER_LIMIT = 500;
export const template = (name: string): string => `modules/${MODULE_ID}/templates/${name}.hbs`;
export const t = (key: string): string => game.i18n.localize(`DHSHEI.${key}`);
export const SESSION_SETTING = "trade";
export const TABLE_SETTING = "lastTable";
export const RANGES_SETTING = "priceRanges";
/** Starting funds of a merchant: 10 chests, in coins. */
export const DEFAULT_FUNDS = 10_000;
