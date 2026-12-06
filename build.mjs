// Builds the browser extension into dist/extension and the pack CLI into dist/chattrove-pack.mjs.
import { build } from "esbuild";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";

const pkg = JSON.parse(await readFile("package.json", "utf8"));
const out = "dist/extension";
await rm("dist", { recursive: true, force: true });
await mkdir(`${out}/ui`, { recursive: true });

const common = { bundle: true, target: "chrome116", logLevel: "warning", legalComments: "none" };
await build({ ...common, entryPoints: ["src/extension/background.ts"], outfile: `${out}/background.js`, format: "esm" });
await build({
  ...common,
  entryPoints: ["src/extension/content/chatgpt.ts", "src/extension/content/claude.ts", "src/extension/content/gemini.ts"],
  outdir: `${out}/content`,
  format: "iife",
});
await build({ ...common, entryPoints: ["src/extension/ui/search.ts", "src/extension/ui/popup.ts"], outdir: `${out}/ui`, format: "iife" });
await build({
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  entryPoints: ["src/cli/pack.ts"],
  outfile: "dist/chattrove-pack.mjs",
  logLevel: "warning",
});

const manifest = JSON.parse(await readFile("src/extension/manifest.json", "utf8"));
manifest.version = pkg.version;
await writeFile(`${out}/manifest.json`, JSON.stringify(manifest, null, 2) + "\n");
for (const f of ["search.html", "search.css", "popup.html", "popup.css"]) await cp(`src/extension/ui/${f}`, `${out}/ui/${f}`);
console.log(`Built ChatTrove ${pkg.version} → ${out}`);
