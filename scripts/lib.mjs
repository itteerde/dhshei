import { cpSync, existsSync, readFileSync, readdirSync, rmSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const ENTRIES = ["module.json", "LICENSE", "dist", "lang", "styles", "templates"];

export const STATIC = {
  files: () => ["lang", "styles", "templates"].flatMap((d) => readdirSync(d).map((f) => join(d, f))).concat("module.json"),
};

export function loadEnv() {
  if (existsSync(".env")) process.loadEnvFile(".env");
}

export function stage(target) {
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  for (const entry of ENTRIES) cpSync(entry, join(target, entry), { recursive: true });
}

export function deploy() {
  loadEnv();
  const data = process.env.FOUNDRY_DATA_PATH;
  if (!data || !existsSync(join(data, "Data", "modules"))) {
    throw new Error("Set FOUNDRY_DATA_PATH in .env to the folder that contains Data/modules.");
  }
  const id = JSON.parse(readFileSync("module.json", "utf8")).id;
  stage(join(data, "Data", "modules", id));
  console.log(`Deployed ${id}. Reload the world in Foundry.`);
}
