// GET   /api/state -> the menu (categories, products, ingredients, options, packs), theme, settings and its revision
// PUT   /api/state -> admin saves the menu / theme / settings. Everything is validated and cleaned on the server.
// PATCH /api/state -> admin sets one dish DISPONIBLE / ÉPUISÉ ({ pid, soldOut }), saved at once (V4)
//                    V6.1: one forfait DISPONIBLE / INDISPONIBLE ({ fplan, available }), or all the forfaits shown / hidden ({ forfaits })
import { handler, send, body, db, K, loadMenu, requireAdmin, fail, core, withLock, limit } from "./_lib.js";

const HEX = /^#[0-9a-f]{6}$/i;
function cleanTheme(t) {
  if (!t || typeof t !== "object") return null;
  const pick = (v, list, d) => (list.includes(v) ? v : d);
  return {
    preset: String(t.preset || "custom").slice(0, 20).replace(/[^\w-]/g, ""),
    primary: HEX.test(t.primary) ? t.primary : "#1c4a6e", accent: HEX.test(t.accent) ? t.accent : "#8fc1d9",
    mode: pick(t.mode, ["light", "dark"], "light"), font: pick(t.font, ["fun", "modern", "rounded"], "fun"),
    layout: pick(t.layout, ["grid", "list"], "grid"), hero: pick(t.hero, ["affiche", "flottant", "simple"], "affiche"),
  };
}
const MENU_FIELDS = ["categories", "ingredients", "groups", "products", "packs", "settings"];

async function write(cur, menu, theme) {
  const next = { ...menu, theme, updatedAt: Date.now() };
  if (Buffer.byteLength(JSON.stringify(next)) > 900_000) fail(413, "Menu trop lourd : les photos doivent passer par l'envoi d'images.");
  const r = await db();
  next.rev = await r.incr(K.menuRev);
  await r.set(K.state, next);
  return next.rev;
}

export default handler({
  async GET(req, res) {
    const { menu, theme, rev } = await loadMenu();
    send(res, 200, { ok: true, live: true, v: core.CORE_VERSION, rev, state: { ...menu, theme } });
  },
  async PUT(req, res) {
    await requireAdmin(req);
    const b = await body(req);
    if (!b || typeof b !== "object") fail(400, "Données invalides.");
    await withLock("state", async () => {
      const cur = await loadMenu();
      if (b.base !== undefined && Number(b.base) !== cur.rev) {
        return send(res, 409, { ok: false, conflict: true, rev: cur.rev, error: "Le menu a été modifié depuis un autre appareil : il vient d'être rechargé, refaites la dernière modification." });
      }
      const merged = { ...cur.menu };
      for (const f of MENU_FIELDS) if (b[f] !== undefined) merged[f] = b[f];
      // settings the page does not send are kept (a page opened before V5 knows neither the zones nor the opening times)
      if (b.settings && typeof b.settings === "object") merged.settings = { ...cur.menu.settings, ...b.settings };
      merged.patches = cur.menu.patches; // the record of one-time updates is the server's, never the browser's
      const menu = core.normalizeMenu(merged);
      // a photo replaced from the admin is shown as it is (the white-background blending was for the V4 photos)
      const was = new Map(cur.menu.products.map((p) => [p.id, p.image]));
      for (const p of menu.products) if (p.blend && was.get(p.id) !== p.image) p.blend = false;
      const theme = b.theme !== undefined ? cleanTheme(b.theme) : cur.theme;
      const rev = await write(cur, menu, theme);
      send(res, 200, { ok: true, rev, state: { ...menu, theme } });
    });
  },
  async PATCH(req, res) {
    await requireAdmin(req);
    await limit("avail", 240, 60);
    const b = await body(req);
    // V6.1: availability of the forfaits, in cascade: the whole section, then each forfait
    if (b && (b.fplan !== undefined || b.forfaits !== undefined)) {
      const plan = b.fplan !== undefined ? core.forfaitPlan(String(b.fplan)) : null;
      if (b.fplan !== undefined && (!plan || typeof b.available !== "boolean")) fail(400, "Indiquez le forfait et sa disponibilité.");
      if (b.fplan === undefined && typeof b.forfaits !== "boolean") fail(400, "Indiquez si les forfaits sont affichés.");
      return withLock("state", async () => {
        const cur = await loadMenu(), st = cur.menu.settings;
        if (plan) { const off = new Set(st.forfaitsOff || []); if (b.available) off.delete(plan.id); else off.add(plan.id); st.forfaitsOff = core.FORFAIT_PLANS.map((p) => p.id).filter((id) => off.has(id)); }
        else st.forfaits = b.forfaits;
        const rev = await write(cur, cur.menu, cur.theme);
        send(res, 200, { ok: true, rev, forfaits: st.forfaits !== false, forfaitsOff: st.forfaitsOff || [] });
      });
    }
    const pid = typeof b?.pid === "string" ? b.pid.slice(0, 60) : "";
    if (!pid || typeof b.soldOut !== "boolean") fail(400, "Indiquez le plat et sa disponibilité.");
    await withLock("state", async () => {
      const cur = await loadMenu();
      const p = cur.menu.products.find((x) => x.id === pid && !x.deleted);
      if (!p) fail(404, "Ce plat n'existe plus : rechargez la page.");
      p.soldOut = b.soldOut;
      const rev = await write(cur, cur.menu, cur.theme);
      send(res, 200, { ok: true, rev, pid, soldOut: p.soldOut });
    });
  },
});
