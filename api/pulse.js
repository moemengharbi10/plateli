// GET /api/pulse -> { m: menu revision, o: orders revision, a: admin password revision }
// The page asks every few seconds; a change in m or o tells it what to reload. The answer is
// cached by Vercel's CDN for 3 seconds, so however many people have the page open, the
// database is read at most once per window (no WebSocket server is needed on Vercel).
// V6: it also starts, at most once a minute and in the background, the creation of the day's forfait orders (see _forfait.js).
import { waitUntil } from "@vercel/functions";
import { handler, send, db, K } from "./_lib.js";
import { materialize } from "./_forfait.js";

export default handler({
  async GET(req, res) {
    const job = materialize().catch((e) => console.error("forfaits:", e && e.message));
    try { waitUntil(job); } catch {}
    const [m, o, a] = await (await db()).mget(K.menuRev, K.ordersRev, K.authRev);
    send(res, 200, { ok: true, m: Number(m) || 0, o: Number(o) || 0, a: Number(a) || 0, t: Date.now() }, {
      "Cache-Control": "public, max-age=0, must-revalidate",
      "CDN-Cache-Control": "public, max-age=3",
      "Vercel-CDN-Cache-Control": "public, max-age=3",
    });
  },
});
