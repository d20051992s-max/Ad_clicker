import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
export function fakeD1() {
  const db = new DatabaseSync(":memory:");
  const mk = (sql, args = []) => ({
    bind: (...a) => mk(sql, a),
    async run() { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
    async first() { return db.prepare(sql).get(...args) ?? null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    _sql: sql, _args: args,
  });
  return { prepare: (s) => mk(s), async batch(list) { for (const s of list) await s.run(); return []; }, raw: db };
}
export function initData(token, user, extra = {}) {
  const p = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify(user), ...extra };
  const check = Object.entries(p).map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(token).digest();
  p.hash = crypto.createHmac("sha256", secret).update(check).digest("hex");
  return new URLSearchParams(p).toString();
}
