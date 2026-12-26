// GET /api/state -> the V2 menu (categories, products, ingredients, options, packs), theme, settings and its revision
// PUT /api/state -> admin saves the menu / theme / settings. Everything is validated and cleaned on the server.
import { handler, send, body, db, K, loadMenu, requireAdmin, fail, core } from "./_lib.js";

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

export default handler({
  async GET(req, res) {
    const { menu, theme, rev } = await loadMenu();
    send(res, 200, { ok: true, live: true, v: core.CORE_VERSION, rev, state: { ...menu, theme } });
  },
  async PUT(req, res) {
    await requireAdmin(req);
    const b = await body(req);
    if (!b || typeof b !== "object") fail(400, "Données invalides.");
    const cur = await loadMenu();
    if (b.base !== undefined && Number(b.base) !== cur.rev) {
      return send(res, 409, { ok: false, conflict: true, rev: cur.rev, error: "Le menu a été modifié depuis un autre appareil : il vient d'être rechargé, refaites la dernière modification." });
    }
    const merged = { ...cur.menu };
    for (const f of MENU_FIELDS) if (b[f] !== undefined) merged[f] = b[f];
    const menu = core.normalizeMenu(merged);
    const theme = b.theme !== undefined ? cleanTheme(b.theme) : cur.theme;
    const next = { ...menu, theme, updatedAt: Date.now() };
    if (Buffer.byteLength(JSON.stringify(next)) > 900_000) fail(413, "Menu trop lourd : les photos doivent passer par l'envoi d'images.");
    const r = await db();
    next.rev = await r.incr(K.menuRev);
    await r.set(K.state, next);
    send(res, 200, { ok: true, rev: next.rev, state: { ...menu, theme } });
  },
});
