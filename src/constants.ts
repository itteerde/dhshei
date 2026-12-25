export const MODULE_ID = "dhshei";
export const VAULT_TYPE = `${MODULE_ID}.vault`;
export const LEDGER_SETTING = "ledger";
export const LEDGER_LIMIT = 500;
export const template = (name: string): string => `modules/${MODULE_ID}/templates/${name}.hbs`;
export const t = (key: string): string => game.i18n.localize(`DHSHEI.${key}`);
