// POST /api/image (admin) {data: "data:image/webp;base64,..."} -> {url: "/api/image?id=..."}
// GET  /api/image?id=...  -> the picture, cached by browsers for a year
// DELETE /api/image?id=... (admin) -> removes an uploaded picture that is no longer used
import crypto from "node:crypto";
import { handler, send, body, db, K, query, requireAdmin, fail } from "./_lib.js";

const TYPES = { "image/webp": 1, "image/jpeg": 1, "image/png": 1 };

export default handler({
  async POST(req, res) {
    await requireAdmin(req);
    const b = await body(req);
    const m = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(String(b?.data || ""));
    if (!m || !TYPES[m[1]]) fail(400, "Image invalide (WebP, JPEG ou PNG).");
    if (m[2].length > 1_200_000) fail(413, "Image trop lourde (900 Ko maximum).");
    const id = crypto.randomBytes(10).toString("base64url");
    await (await db()).set(K.img(id), { type: m[1], b64: m[2] });
    send(res, 201, { ok: true, url: "/api/image?id=" + id });
  },
  async DELETE(req, res) {
    await requireAdmin(req);
    const id = query(req).get("id") || "";
    if (!/^[\w-]{6,40}$/.test(id)) fail(400, "Image invalide.");
    await (await db()).del(K.img(id));
    send(res, 200, { ok: true });
  },
  async GET(req, res) {
    const id = query(req).get("id") || "";
    if (!/^[\w-]{6,40}$/.test(id)) fail(400, "Image invalide.");
    const img = await (await db()).get(K.img(id));
    if (!img) fail(404, "Image introuvable.");
    res.statusCode = 200;
    res.setHeader("Content-Type", img.type);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.end(Buffer.from(img.b64, "base64"));
  },
});
