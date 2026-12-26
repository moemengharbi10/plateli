// Restauration à partir d'un fichier de tools/backup.mjs.
//
//   node tools/restore.mjs backups\plateli-2026-12-26-0200.json           -> montre ce qui serait fait, ne change rien
//   node tools/restore.mjs backups\plateli-2026-12-26-0200.json --yes     -> remet le menu et les photos
//   ... --yes --orders                                                   -> remet aussi les commandes absentes
//
// Le menu actuel est d'abord copié dans plateli:state:before-restore. Les commandes déjà présentes ne sont
// jamais écrasées : seules celles qui manquent sont remises. Les pages ouvertes se rechargent d'elles-mêmes.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { loadEnvFile } from "./backup.mjs";

export async function restoreBackup(r, K, data, { orders = false } = {}) {
  if (!data || data.app !== "plateli" || !data.state) throw new Error("Ce fichier n'est pas une sauvegarde PLATELI.");
  const done = { menu: false, images: 0, orders: 0 };
  const cur = await r.get(K.state);
  if (cur) await r.set(K.state + ":before-restore", cur);
  for (const [id, img] of Object.entries(data.images || {})) if (await r.set(K.img(id), img, { nx: true })) done.images++;
  const rev = await r.incr(K.menuRev);
  await r.set(K.state, { ...data.state, rev, updatedAt: Date.now() });
  done.menu = true;
  if (orders) {
    for (const o of data.orders || []) {
      if (!o || !o.id) continue;
      if (await r.set(K.order(o.id), o, { nx: true })) { await r.zadd(K.orders, { score: o.at || Date.now(), member: o.id }); done.orders++; }
    }
    const seq = Number(data.counters && data.counters.seq) || 0, now = Number(await r.get(K.seq)) || 0;
    if (seq > now) await r.set(K.seq, seq); // order numbers never go back
    if (done.orders) await r.incr(K.ordersRev);
  }
  return done;
}

async function main() {
  const file = process.argv[2], yes = process.argv.includes("--yes"), withOrders = process.argv.includes("--orders");
  if (!file) { console.error("Indiquez le fichier de sauvegarde : node tools/restore.mjs backups\\plateli-....json [--yes] [--orders]"); process.exit(1); }
  const data = JSON.parse(readFileSync(file, "utf8"));
  console.log(`Sauvegarde du ${data.at} : menu v${data.state?.v} · ${data.orders?.length || 0} commandes · ${Object.keys(data.images || {}).length} photos`);
  if (!yes) { console.log("Rien n'a été modifié. Ajoutez --yes pour restaurer le menu et les photos (et --orders pour les commandes absentes)."); return; }
  loadEnvFile();
  if (!(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL)) { console.error("KV_REST_API_URL manquant : mettez les variables Upstash dans .env.local."); process.exit(1); }
  const { db, K } = await import("../api/_lib.js");
  const done = await restoreBackup(await db(), K, data, { orders: withOrders });
  console.log(`Restauré : menu ${done.menu ? "oui" : "non"} · photos ajoutées ${done.images} · commandes ajoutées ${done.orders}. L'ancien menu est dans plateli:state:before-restore.`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e.message || e); process.exit(1); });
