// Builds the browser extension into dist/extension and the command-line tool into dist/chattrove.mjs.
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
  entryPoints: ["src/extension/content/chatgpt.ts", "src/extension/content/claude.ts", "src/extension/content/gemini.ts", "src/extension/content/deepseek.ts", "src/extension/content/kimi.ts"],
  outdir: `${out}/content`,
  format: "iife",
});
await build({ ...common, entryPoints: ["src/extension/ui/search.ts", "src/extension/ui/popup.ts"], outdir: `${out}/ui`, format: "iife" });
// The search engine (offscreen document). The embedding library is loaded on demand, so it is split into its own file.
await build({ ...common, entryPoints: ["src/extension/engine/engine.ts"], outdir: `${out}/engine`, format: "esm", splitting: true, chunkNames: "[name]-[hash]", external: ["node:*", "fs", "path", "url", "sharp", "onnxruntime-node"] });
await mkdir(`${out}/ort`, { recursive: true });
for (const f of ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"]) await cp(`node_modules/onnxruntime-web/dist/${f}`, `${out}/ort/${f}`);
await cp("src/extension/engine/engine.html", `${out}/engine/engine.html`);
await mkdir(`${out}/icons`, { recursive: true });
for (const n of [16, 32, 48, 128]) await cp(`src/extension/icons/icon${n}.png`, `${out}/icons/icon${n}.png`);
await build({
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  entryPoints: ["src/cli/chattrove.ts"],
  outfile: "dist/chattrove.mjs",
  define: { __VERSION__: JSON.stringify(pkg.version) },
  logLevel: "warning",
});

const manifest = JSON.parse(await readFile("src/extension/manifest.json", "utf8"));
manifest.version = pkg.version;
await writeFile(`${out}/manifest.json`, JSON.stringify(manifest, null, 2) + "\n");
for (const f of ["search.html", "search.css", "popup.html", "popup.css"]) await cp(`src/extension/ui/${f}`, `${out}/ui/${f}`);
console.log(`Built ChatTrove ${pkg.version} → ${out}`);
