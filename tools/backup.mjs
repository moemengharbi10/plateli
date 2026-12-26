// Sauvegarde complète de la base PLATELI dans un fichier JSON : menu (et ses anciennes versions gardées),
// toutes les commandes, les photos envoyées depuis l'admin, les compteurs.
// Lecture seule : ce script ne modifie rien.
//
//   node tools/backup.mjs                 -> backups/plateli-AAAA-MM-JJ-HHMM.json
//   node tools/backup.mjs D:\sauvegardes  -> dans ce dossier
//
// Il lit KV_REST_API_URL et KV_REST_API_TOKEN (Vercel → Storage → votre base → .env.local) dans
// l'environnement ou dans un fichier .env.local à la racine du projet. Gardez ces fichiers privés.
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export function loadEnvFile() {
  for (const f of [".env.local", ".env"]) {
    const p = path.join(root, f);
    if (!existsSync(p)) continue;
    for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*"?(.*?)"?\s*$/.exec(line);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    }
  }
}
const imageIds = (v) => [...JSON.stringify(v ?? null).matchAll(/\/api\/image\?id=([\w-]{6,40})/g)].map((m) => m[1]);

export async function makeBackup(r, K) {
  const [state, v1, v2, seq, menuRev, ordersRev] = await r.mget(K.state, K.stateV1, K.stateV2, K.seq, K.menuRev, K.ordersRev);
  const ids = await r.zrange(K.orders, 0, 1_000_000);
  const orders = [];
  for (let i = 0; i < ids.length; i += 100) orders.push(...(await r.mget(...ids.slice(i, i + 100).map(K.order))).filter(Boolean));
  const images = {};
  for (const id of new Set([...imageIds(state), ...imageIds(v1), ...imageIds(v2)])) { const img = await r.get(K.img(id)); if (img) images[id] = img; }
  return { app: "plateli", format: 1, at: new Date().toISOString(), state, backups: { v1, v2 }, counters: { seq, menuRev, ordersRev }, orders, images };
}

async function main() {
  loadEnvFile();
  if (!(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL)) { console.error("KV_REST_API_URL manquant : mettez les variables Upstash dans .env.local (voir README)."); process.exit(1); }
  const { db, K } = await import("../api/_lib.js");
  const data = await makeBackup(await db(), K);
  const dir = path.resolve(process.argv[2] || path.join(root, "backups"));
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `plateli-${data.at.slice(0, 16).replace(/[T:]/g, (c) => (c === "T" ? "-" : ""))}.json`);
  writeFileSync(file, JSON.stringify(data));
  console.log(`Sauvegarde écrite : ${file}\n  menu : ${data.state ? "oui (v" + data.state.v + ")" : "aucun"} · commandes : ${data.orders.length} · photos : ${Object.keys(data.images).length}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e.message || e); process.exit(1); });
