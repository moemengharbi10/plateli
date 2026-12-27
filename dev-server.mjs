// Local server for testing PLATELI on your computer: `npm start` then open http://localhost:3000
// It serves the site and runs the same API functions as Vercel.
// Without database variables, orders are kept in memory (lost when you stop the server).
// To use your real Upstash database locally, put its variables in a .env.local file.
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
// PLATELI_NO_ENV_FILE=1 (used by the tests) never reads these files, so a test can never reach the real database.
// A variable already set, even to "", is never replaced.
for (const f of process.env.PLATELI_NO_ENV_FILE ? [] : [".env.local", ".env.development.local", ".env"]) {
  const p = path.join(root, f);
  if (!existsSync(p)) continue;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*"?(.*?)"?\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
if (!process.env.ADMIN_PASSWORD) process.env.ADMIN_PASSWORD = "admin123";

// the same security and cache headers as on Vercel (vercel.json), so local tests see what production sends
let HEADERS = [];
try { HEADERS = JSON.parse(readFileSync(path.join(root, "vercel.json"), "utf8")).headers.map((h) => ({ re: new RegExp("^" + h.source.replace(/\(\.\*\)/g, ".*") + "$"), headers: h.headers })); } catch {}
const applyHeaders = (res, pathname) => { for (const h of HEADERS) if (h.re.test(pathname)) for (const { key, value } of h.headers) res.setHeader(key, value); };
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const port = Number(process.env.PORT || 3000);

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    applyHeaders(res, url.pathname);
    const m = /^\/api\/([a-z][a-z-]*)\/?$/.exec(url.pathname);
    if (m) {
      const file = path.join(root, "api", m[1] + ".js");
      if (!existsSync(file)) { res.statusCode = 404; return res.end('{"ok":false,"error":"Service introuvable."}'); }
      const mod = await import(pathToFileURL(file).href);
      return await mod.default(req, res);
    }
    let p = decodeURIComponent(url.pathname);
    if (p.endsWith("/")) p += "index.html";
    const file = path.normalize(path.join(root, p));
    if (!file.startsWith(root) || p.includes("/api/") || p.startsWith("/.")) { res.statusCode = 404; return res.end("Introuvable"); }
    const st = await stat(file).catch(() => null);
    if (!st || !st.isFile()) { res.statusCode = 404; return res.end("Introuvable"); }
    res.setHeader("Content-Type", TYPES[path.extname(file).toLowerCase()] || "application/octet-stream");
    res.end(await readFile(file));
  } catch (e) {
    console.error(e);
    res.statusCode = 500; res.end("Erreur");
  }
}).listen(port, () => {
  const db = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL ? "base Upstash Redis" : "base en mémoire (données perdues à l'arrêt)";
  console.log(`PLATELI : http://localhost:${port}  ·  admin : http://localhost:${port}/#admin  ·  ${db}`);
  console.log(process.env.ADMIN_PASSWORD === "admin123" ? "Mot de passe admin local : admin123 (définissez ADMIN_PASSWORD dans .env.local pour le changer)" : "Mot de passe admin : celui de ADMIN_PASSWORD (fichier .env.local)");
});
