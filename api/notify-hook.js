// Public receipts, each one checked before it changes anything:
//   GET  ?p=whatsapp            Meta webhook verification (WHATSAPP_VERIFY_TOKEN)
//   POST ?p=whatsapp            WhatsApp statuses, signed X-Hub-Signature-256 with WHATSAPP_APP_SECRET
//   POST ?p=twilio              Twilio SMS statuses, signed X-Twilio-Signature with the Twilio auth token
//   POST ?p=push                an admin device confirms it showed a push notification (signed by the server)
import crypto from "node:crypto";
import { handler, send, fail, limit, ip, query } from "./_lib.js";
import * as N from "./_notify.js";

const E = (k) => String(process.env[k] ?? "").trim();
async function raw(req) {
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody;
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 1_000_000) fail(413, "Trop gros."); chunks.push(c); }
  return Buffer.concat(chunks);
}
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export default handler({
  async GET(req, res) {
    const q = query(req);
    if (q.get("p") !== "whatsapp") fail(404, "Introuvable.");
    const want = E("WHATSAPP_VERIFY_TOKEN");
    if (!want || q.get("hub.mode") !== "subscribe" || !same(q.get("hub.verify_token") || "", want)) fail(403, "Refusé.");
    res.statusCode = 200; res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end(String(q.get("hub.challenge") || "").slice(0, 200));
  },
  async POST(req, res) {
    const p = query(req).get("p");
    await limit("hook:" + ip(req), 600, 60);
    const buf = await raw(req);
    if (p === "push") {
      let b = null; try { b = JSON.parse(buf.toString("utf8")); } catch {}
      if (!b || typeof b.ev !== "string" || typeof b.dk !== "string" || typeof b.ack !== "string") fail(400, "Invalide.");
      if (!same(b.ack, await N.ackToken(b.ev, b.dk))) fail(403, "Refusé.");
      await N.markDelivery(b.ev, b.dk, "delivered");
      return send(res, 200, { ok: true });
    }
    if (p === "whatsapp") {
      const secret = E("WHATSAPP_APP_SECRET");
      if (!secret) fail(403, "WHATSAPP_APP_SECRET manquant : accusés refusés.");
      const sig = String(req.headers["x-hub-signature-256"] || "");
      if (!same(sig, "sha256=" + crypto.createHmac("sha256", secret).update(buf).digest("hex"))) fail(403, "Signature invalide.");
      let b = null; try { b = JSON.parse(buf.toString("utf8")); } catch {}
      for (const e of b?.entry || []) for (const c of e.changes || []) for (const s of c.value?.statuses || []) {
        const st = { sent: "accepted", delivered: "delivered", read: "read", failed: "failed" }[s.status];
        if (st && s.id) await N.receipt("whatsapp", String(s.id), st, s.errors?.[0] ? `WhatsApp : ${s.errors[0].title || s.errors[0].message || s.errors[0].code}` : "");
      }
      return send(res, 200, { ok: true });
    }
    if (p === "twilio") {
      const tok = E("SMS_API_SECRET");
      if (!tok) fail(403, "Refusé.");
      const params = Object.fromEntries(new URLSearchParams(buf.toString("utf8")));
      const url = `${N.publicUrl()}/api/notify-hook?p=twilio`; // exactly the StatusCallback sent with the SMS
      const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
      if (!same(String(req.headers["x-twilio-signature"] || ""), crypto.createHmac("sha1", tok).update(data).digest("base64"))) fail(403, "Signature invalide.");
      const st = { delivered: "delivered", undelivered: "failed", failed: "failed" }[params.MessageStatus];
      if (st && params.MessageSid) await N.receipt("sms", params.MessageSid, st, params.ErrorCode ? `Opérateur : erreur ${params.ErrorCode}` : "Non délivré par l'opérateur.");
      res.statusCode = 204; return res.end();
    }
    fail(404, "Introuvable.");
  },
});
