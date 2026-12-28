// Admin only. "Notifications & Alertes" in the admin.
// GET  /api/notify                -> channels (configured or not, never a secret), recipients (masked), devices, history
// PUT  /api/notify                -> { enabled: { push, telegram, sms, whatsapp }, admins: [{ name, phone, tg, tgName }], group: { id, name } }
// POST /api/notify { op }         -> test (ch, who) · retry (id, k) · tick · tg-find · push-key · push-sub (sub, label) · push-unsub (id | endpoint)
import { handler, send, body, requireAdmin, fail, limit, ip } from "./_lib.js";
import * as N from "./_notify.js";

const E = (k) => String(process.env[k] ?? "").trim();

async function overview() {
  const cfg = await N.loadCfg(), info = N.channelInfo();
  const admins = cfg.admins.map((a, i) => {
    const envPhone = N.normPhone(E(`ADMIN_PHONE_${i + 1}`)), envTg = E(`TELEGRAM_CHAT_ID_ADMIN_${i + 1}`);
    const phone = a.phone || envPhone, tg = a.tg || envTg;
    return { name: a.name, phone: N.maskPhone(phone), phoneSrc: a.phone ? "admin" : envPhone ? "env" : "", tg: !!tg, tgName: a.tg ? a.tgName : envTg ? "chat défini dans Vercel" : "", tgSrc: a.tg ? "admin" : envTg ? "env" : "" };
  });
  const base = N.publicUrl(), g = N.groupOf(cfg);
  return {
    enabled: cfg.enabled, channels: info, admins, group: g ? { name: g.name, src: g.src } : null, devices: await N.pushDevices(), history: await N.history(30),
    hooks: { twilio: `${base}/api/notify-hook?p=twilio`, whatsapp: `${base}/api/notify-hook?p=whatsapp` },
  };
}

export default handler({
  async GET(req, res) {
    await requireAdmin(req);
    send(res, 200, { ok: true, ...(await overview()) });
  },
  async PUT(req, res) {
    await requireAdmin(req);
    const b = await body(req);
    if (!b || typeof b !== "object") fail(400, "Données invalides.");
    await N.saveCfg(b);
    send(res, 200, { ok: true, ...(await overview()) });
  },
  async POST(req, res) {
    await requireAdmin(req);
    await limit("notify:" + ip(req), 90, 60);
    const b = (await body(req)) || {};
    switch (b.op) {
      case "test": {
        if (!N.SERVER_CHANNELS.includes(b.ch)) fail(400, "Canal inconnu.");
        await limit("notify-test:" + b.ch, 12, 600); // tests cost money on SMS / WhatsApp
        const who = b.who === "group" ? "group" : Number.isInteger(b.who) && b.who >= 0 && b.who < N.ADMIN_COUNT ? b.who : "all";
        const ev = N.testEvent(b.ch, who);
        await N.dispatch(ev); // waits for the answer of the provider (a few seconds at most)
        const h = (await N.history(10)).find((x) => x.id === ev.id);
        return send(res, 200, { ok: true, test: h || null });
      }
      case "retry": {
        if (typeof b.id !== "string" || typeof b.k !== "string") fail(400, "Envoi inconnu.");
        const d = await N.retry(b.id, b.k);
        if (!d) fail(404, "Envoi introuvable.");
        return send(res, 200, { ok: true, delivery: { k: d.k, status: d.status, error: d.error || "", detail: d.detail || "", tries: d.tries } });
      }
      case "tick":
        return send(res, 200, { ok: true, ...(await N.tick()) });
      case "tg-find": {
        // the chats that wrote to the bot recently (send /start to the bot first)
        const token = E("TELEGRAM_BOT_TOKEN");
        if (!token) fail(400, "Ajoutez d'abord TELEGRAM_BOT_TOKEN dans Vercel puis redéployez.");
        let j = null;
        try { const r = await fetch(`${E("TELEGRAM_API_BASE") || "https://api.telegram.org"}/bot${token}/getUpdates?limit=100`, { signal: AbortSignal.timeout(8000) }); j = await r.json(); } catch { fail(502, "Telegram ne répond pas, réessayez."); }
        if (!j || !j.ok) fail(502, "Telegram : " + String(j?.description || "erreur").slice(0, 120));
        const chats = new Map();
        for (const u of j.result || []) {
          const c = (u.message || u.edited_message || u.my_chat_member || u.chat_member)?.chat;
          if (c && c.type === "private") chats.set(String(c.id), { id: String(c.id), type: "private", name: [c.first_name, c.last_name].filter(Boolean).join(" ").slice(0, 40) || "Sans nom", username: c.username ? "@" + c.username : "" });
          // V5: the groups the bot was added to (removed from a group: dropped from the list)
          if (c && (c.type === "group" || c.type === "supergroup")) {
            const st = u.my_chat_member?.new_chat_member?.status;
            if (st === "left" || st === "kicked") chats.delete(String(c.id));
            else chats.set(String(c.id), { id: String(c.id), type: "group", name: String(c.title || "Groupe").slice(0, 60), username: "" });
          }
          // a group that became a supergroup: only the new id is kept
          const to = u.message?.migrate_to_chat_id;
          if (c && to) chats.delete(String(c.id));
        }
        return send(res, 200, { ok: true, chats: [...chats.values()] });
      }
      case "push-key":
        return send(res, 200, { ok: true, key: (await N.vapidKeys()).publicKey });
      case "push-sub": {
        const id = await N.addPushSub(b.sub, b.label);
        return send(res, 200, { ok: true, id, devices: await N.pushDevices() });
      }
      case "push-unsub":
        await N.removePushSub({ id: typeof b.id === "string" ? b.id : "", endpoint: typeof b.endpoint === "string" ? b.endpoint : "" });
        return send(res, 200, { ok: true, devices: await N.pushDevices() });
      default:
        fail(400, "Action inconnue.");
    }
  },
});
