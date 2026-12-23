// GET  /api/state  -> menu, theme and settings for everyone (null fields = use the site defaults)
// PUT  /api/state  -> admin saves menu / theme / settings
import { handler, send, body, db, K, loadState, requireAdmin, fail } from "./_lib.js";

const FIELDS = ["ings", "dishes", "drinks", "packs", "theme", "settings"];

export default handler({
  async GET(req, res) {
    const st = await loadState();
    send(res, 200, { ok: true, live: true, state: st });
  },
  async PUT(req, res) {
    requireAdmin(req);
    const b = await body(req);
    if (!b || typeof b !== "object") fail(400, "Données invalides.");
    const cur = (await loadState()) || {};
    const next = { ...cur };
    for (const f of FIELDS) if (b[f] !== undefined) next[f] = b[f];
    for (const f of ["ings", "dishes", "drinks", "packs"]) if (next[f] !== undefined && !Array.isArray(next[f])) fail(400, `Champ ${f} invalide.`);
    if (next.settings && !(Number.isInteger(next.settings.fee) && next.settings.fee >= 0 && next.settings.fee <= 50000)) fail(400, "Frais de livraison invalides.");
    const size = Buffer.byteLength(JSON.stringify(next));
    if (size > 900_000) fail(413, "Menu trop lourd : utilisez l'envoi de photos (les photos ne doivent pas être stockées dans le menu).");
    next.updatedAt = Date.now();
    await (await db()).set(K.state, next);
    send(res, 200, { ok: true, updatedAt: next.updatedAt });
  },
});
