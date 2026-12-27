// Admin password: ADMIN_PASSWORD, change from the admin (salted scrypt hash in the database), sessions
// signed out by a change, recovery by a new ADMIN_PASSWORD.
import test from "node:test";
import assert from "node:assert/strict";

for (const k of ["KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "VERCEL_ENV"]) delete process.env[k];
process.env.ADMIN_PASSWORD = "Test-pass-123@";
const L = await import("../api/_lib.js");
const req = (tok) => ({ headers: { authorization: "Bearer " + tok } });

test("password from ADMIN_PASSWORD, change, old sessions signed out, recovery through ADMIN_PASSWORD", async () => {
  assert.equal(await L.checkPassword("Test-pass-123@"), true);
  assert.equal(await L.checkPassword("Test-pass-123"), false);
  assert.equal(await L.checkPassword(undefined), false);
  const t1 = await L.makeToken();
  await L.requireAdmin(req(t1));

  await L.setPassword("Nouveau-Pass-2027");
  const rec = await (await L.db()).get(L.K.adminPass);
  assert.ok(rec.hash && rec.salt); assert.ok(!JSON.stringify(rec).includes("Nouveau-Pass-2027")); // never stored in clear
  assert.equal(await L.checkPassword("Nouveau-Pass-2027"), true);
  assert.equal(await L.checkPassword("Test-pass-123@"), false);
  await assert.rejects(L.requireAdmin(req(t1)), (e) => e.status === 401); // every older session must log in again
  const t2 = await L.makeToken();
  await L.requireAdmin(req(t2));

  // forgotten password: a new ADMIN_PASSWORD in Vercel takes over again
  process.env.ADMIN_PASSWORD = "recuperation-2027";
  assert.equal(await L.checkPassword("recuperation-2027"), true);
  assert.equal(await L.checkPassword("Nouveau-Pass-2027"), false);
  await assert.rejects(L.requireAdmin(req(t2)), (e) => e.status === 401);
  await assert.rejects(L.requireAdmin(req("123.abc")), (e) => e.status === 401);
  delete process.env.ADMIN_PASSWORD;
  await assert.rejects(L.checkPassword("x"), (e) => e.status === 500);
});
