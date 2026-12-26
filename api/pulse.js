// GET /api/pulse -> { m: menu revision, o: orders revision, a: admin password revision }
// The page asks every few seconds; a change in m or o tells it what to reload. The answer is
// cached by Vercel's CDN for 3 seconds, so however many people have the page open, the
// database is read at most once per window (no WebSocket server is needed on Vercel).
import { handler, send, db, K } from "./_lib.js";

export default handler({
  async GET(req, res) {
    const [m, o, a] = await (await db()).mget(K.menuRev, K.ordersRev, K.authRev);
    send(res, 200, { ok: true, m: Number(m) || 0, o: Number(o) || 0, a: Number(a) || 0, t: Date.now() }, {
      "Cache-Control": "public, max-age=0, must-revalidate",
      "CDN-Cache-Control": "public, max-age=3",
      "Vercel-CDN-Cache-Control": "public, max-age=3",
    });
  },
});
