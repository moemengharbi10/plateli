// Retour arrière de la mise à jour V4 du menu (+1,000 DT sur Bowlita, Slayta, Toasty Toast et les 2 nouvelles
// photos), sans toucher au reste du menu (disponibilités, autres prix, plats ajoutés depuis, commandes).
//
//   node tools/rollback-v4.mjs           -> montre chaque changement, ne modifie rien
//   node tools/rollback-v4.mjs --yes     -> applique (le menu actuel est d'abord copié dans plateli:state:before-rollback-v4)
//
// La mise à jour reste marquée comme faite : elle ne se réappliquera pas toute seule ensuite.
// Ces commandes lisent KV_REST_API_URL et KV_REST_API_TOKEN dans .env.local (comme npm run backup).
import { pathToFileURL } from "node:url";
import { loadEnvFile } from "./backup.mjs";

export const V4_PATCH = "2026-12-v4";
const CATS = ["bowlita", "slayta", "toasts"];

export async function planRollback(r, K, core) {
  const st = await r.get(K.state);
  if (!st || !Array.isArray(st.products)) throw new Error("Aucun menu dans la base.");
  const done = new Set([...(st.patches || []), ...(((await r.get(K.patchesDone)) || []))]);
  if (!done.has(V4_PATCH)) throw new Error("La mise à jour V4 n'a pas encore été appliquée à ce menu : rien à annuler.");
  if (((await r.get(K.patchesUndone)) || []).includes(V4_PATCH)) throw new Error("La mise à jour V4 a déjà été annulée.");
  const pre = await r.get(K.statePre(V4_PATCH));
  const next = JSON.parse(JSON.stringify(st)), changes = [];
  for (const p of next.products) {
    if (CATS.includes(p.cat) && !p.deleted && p.price > 1000) { changes.push(`${p.name} : ${core.fmtDT(p.price)} -> ${core.fmtDT(p.price - 1000)}`); p.price -= 1000; }
    if (/-v4\.webp$/.test(p.image || "")) {
      const old = (pre && (pre.products || []).find((x) => x.id === p.id)?.image) || `img/p/${p.id}.webp`;
      changes.push(`${p.name} : photo ${p.image} -> ${old}`); p.image = old; p.blend = false;
    }
  }
  next.patches = [...done];
  return { next, changes, current: st };
}
export async function applyRollback(r, K, plan) {
  await r.set(K.state + ":before-rollback-v4", plan.current);
  const rev = await r.incr(K.menuRev);
  await r.set(K.state, { ...plan.next, rev, updatedAt: Date.now() });
  await r.set(K.patchesDone, plan.next.patches);
  await r.set(K.patchesUndone, [...(((await r.get(K.patchesUndone)) || [])), V4_PATCH]);
  return rev;
}

async function main() {
  const yes = process.argv.includes("--yes");
  loadEnvFile();
  if (!(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL)) { console.error("KV_REST_API_URL manquant : mettez les variables Upstash dans .env.local (puis supprimez-les après)."); process.exit(1); }
  const { db, K, core } = await import("../api/_lib.js");
  const r = await db();
  const plan = await planRollback(r, K, core);
  console.log(plan.changes.length ? plan.changes.map((c) => "  " + c).join("\n") : "  (aucun changement)");
  if (!yes) { console.log("\nRien n'a été modifié. Ajoutez --yes pour appliquer ces changements."); return; }
  await applyRollback(r, K, plan);
  console.log("\nFait. Le menu d'avant est gardé dans plateli:state:before-rollback-v4. Les pages ouvertes se mettent à jour d'elles-mêmes.");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e.message || e); process.exit(1); });
