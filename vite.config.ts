import { defineConfig } from "vite";
import { deploy, STATIC } from "./scripts/lib.mjs";

export default defineConfig(({ mode }) => ({
  build: {
    outDir: "dist",
    sourcemap: true,
    minify: false,
    lib: { entry: "src/main.ts", formats: ["es"], fileName: () => "main.js" },
  },
  plugins: mode === "deploy" ? [{
    name: "dhshei-deploy",
    buildStart() { for (const file of STATIC.files()) this.addWatchFile(file); },
    closeBundle() { deploy(); },
  }] : [],
  test: {
    include: ["tests/**/*.test.ts"],
    coverage: { include: ["src/domain/**"], thresholds: { lines: 80 } },
  },
}));
