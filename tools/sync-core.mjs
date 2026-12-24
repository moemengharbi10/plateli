// Copies the shared core (api/_core.js, between the CORE markers) into index.html.
// Run after editing api/_core.js:  npm run sync-core      (npm test fails if they differ)
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const A = "/* CORE:START */", B = "/* CORE:END */";
export function coreBlock(text) { const a = text.indexOf(A), b = text.indexOf(B); if (a < 0 || b < 0) throw new Error("CORE markers missing"); return text.slice(a, b + B.length); }
const core = coreBlock(readFileSync(path.join(root, "api/_core.js"), "utf8"));
const file = path.join(root, "index.html");
const html = readFileSync(file, "utf8");
const next = html.replace(coreBlock(html), () => core);
if (process.argv.includes("--check")) {
  if (next !== html) { console.error("index.html n'a pas le même core que api/_core.js : lancez npm run sync-core"); process.exit(1); }
  console.log("core identique dans index.html et api/_core.js");
} else { writeFileSync(file, next); console.log(next === html ? "déjà à jour" : "index.html mis à jour"); }
