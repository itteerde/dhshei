import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadEnv } from "./lib.mjs";

loadEnv();
const { FOUNDRY_APP_PATH: app, FOUNDRY_DATA_PATH: data } = process.env;
if (!app || !data) {
  console.warn("Skipped: set FOUNDRY_APP_PATH and FOUNDRY_DATA_PATH in .env.");
  process.exit(0);
}
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const older = (a, b) => a.localeCompare(b, undefined, { numeric: true }) < 0;
const manifest = json("module.json");
const system = manifest.relationships.systems[0];

const appPackage = [join(app, "resources", "app", "package.json"), join(app, "package.json")].find(existsSync);
if (!appPackage) throw new Error("No Foundry package.json under FOUNDRY_APP_PATH.");
const { release } = json(appPackage);
const core = `${release.generation}.${release.build}`;
const installed = json(join(data, "Data", "systems", system.id, "system.json"));

const problems = [];
if (older(core, manifest.compatibility.minimum)) problems.push(`Foundry ${core} < ${manifest.compatibility.minimum}`);
if (older(installed.version, system.compatibility.minimum)) problems.push(`${system.id} ${installed.version} < ${system.compatibility.minimum}`);
for (const type of ["character", "party"]) {
  if (!installed.documentTypes?.Actor?.[type]) problems.push(`System has no actor type "${type}"`);
}
console.log(`Foundry ${core}, ${system.id} ${installed.version}`);
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("Install check passed.");
