// POST /api/login {password}           -> {token} valid 12 hours
// PUT  /api/login {current, next} (admin) -> changes the admin password; every other session is signed out,
//                                            the answer carries a new token for the admin who changed it
import { handler, send, body, ip, limit, checkPassword, setPassword, makeToken, requireAdmin, fail } from "./_lib.js";

export default handler({
  async POST(req, res) {
    await limit("login:" + ip(req), 8, 600);
    const b = await body(req);
    if (!(await checkPassword(b?.password))) fail(401, "Mot de passe incorrect.");
    send(res, 200, { ok: true, token: await makeToken() });
  },
  async PUT(req, res) {
    await requireAdmin(req);
    await limit("pwchange:" + ip(req), 8, 600);
    const b = await body(req);
    const current = String(b?.current ?? ""), next = String(b?.next ?? "");
    if (!(await checkPassword(current))) fail(403, "Le mot de passe actuel est incorrect.");
    if (next.length < 8) fail(400, "Le nouveau mot de passe doit faire au moins 8 caractères.");
    if (next.length > 128) fail(400, "Le nouveau mot de passe est trop long (128 caractères au maximum).");
    if (/[\u0000-\u001f\u007f]/.test(next)) fail(400, "Le nouveau mot de passe contient un caractère invalide.");
    if (next === current) fail(400, "Choisissez un mot de passe différent de l'actuel.");
    await setPassword(next);
    send(res, 200, { ok: true, token: await makeToken() });
  },
});
