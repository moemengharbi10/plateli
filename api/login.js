// POST /api/login {password} -> {token} valid 12 hours
import { handler, send, body, ip, limit, checkPassword, makeToken, fail } from "./_lib.js";

export default handler({
  async POST(req, res) {
    await limit("login:" + ip(req), 8, 600);
    const b = await body(req);
    if (!checkPassword(b?.password)) fail(401, "Mot de passe incorrect.");
    send(res, 200, { ok: true, token: makeToken() });
  },
});
