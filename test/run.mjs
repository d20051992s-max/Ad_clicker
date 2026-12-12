import worker from "../worker.js";
import { fakeD1, initData } from "./harness.mjs";
import crypto from "node:crypto";
import assert from "node:assert/strict";
const TOKEN = "123:TEST";
const env = { DB: fakeD1(), BOT_TOKEN: TOKEN, ADMIN_IDS: "1", BOT_USERNAME: "adbot" };
let tgMember = false;
globalThis.fetch = async (u) => { if (String(u).includes("getChatMember")) return new Response(JSON.stringify({ ok: true, result: { status: tgMember ? "member" : "left" } })); return new Response(JSON.stringify({ ok: true })); };
const call = async (uid, path, body = {}, startParam) => {
  const user = { id: uid, first_name: "U" + uid };
  const r = await worker.fetch(new Request("https://x" + path, { method: "POST", headers: { authorization: "tma " + initData(TOKEN, user, startParam ? { start_param: startParam } : {}) }, body: JSON.stringify(body) }), env);
  return { s: r.status, ...(await r.json()) };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const ok = (name) => console.log("✓", name, ++n);

// auth
let r = await worker.fetch(new Request("https://x/api/state", { method: "POST", headers: { authorization: "tma hash=bad&user=%7B%22id%22%3A1%7D" }, body: "{}" }), env);
assert.equal(r.status, 401); ok("подделанный initData отклонён");
r = await worker.fetch(new Request("https://x/api/state", { method: "POST", body: "{}" }), env); assert.equal(r.status, 401); ok("без авторизации 401");
r = await worker.fetch(new Request("https://x/")); assert.ok((await r.text()).includes("AD ")); ok("главная страница отдаётся");
r = await worker.fetch(new Request("https://x/hero.jpg")); assert.equal(r.headers.get("content-type"), "image/jpeg"); assert.ok((await r.arrayBuffer()).byteLength > 40000); ok("картинка отдаётся");

// state + tap
r = await call(10, "/api/state"); assert.equal(r.me.coins, 0); assert.equal(r.me.energy, 500);
r = await call(10, "/api/tap", { n: 50 }); assert.ok(r.accepted <= 50 + 0 && r.accepted > 0); const first = r.accepted; ok("тапы приняты: " + first);
r = await call(10, "/api/tap", { n: 5000 }); assert.ok(r.accepted <= 20 + 14, "лимит скорости: " + r.accepted); ok("автокликер режется: " + r.accepted);
// energy cap
const raw = env.DB.raw; raw.prepare("UPDATE users SET last_tap_ts=0, energy=3, energy_ts=?").run(Date.now());
r = await call(10, "/api/tap", { n: 100 }); assert.ok(r.accepted <= 4); ok("тапы не больше энергии: " + r.accepted);

// upgrades
raw.prepare("UPDATE users SET coins=100000 WHERE id=10").run();
r = await call(10, "/api/upgrade", { kind: "tap" }); assert.equal(r.me.power, 2); ok("мультитап: 2 монеты за клик");
r = await call(10, "/api/upgrade", { kind: "energy" }); assert.equal(r.me.maxEnergy, 750);
r = await call(10, "/api/upgrade", { kind: "regen" }); assert.equal(r.me.regen, 2); ok("энергия/реген прокачиваются");
r = await call(10, "/api/upgrade", { kind: "hack" }); assert.equal(r.s, 400);
raw.prepare("UPDATE users SET coins=0 WHERE id=10").run();
r = await call(10, "/api/upgrade", { kind: "tap" }); assert.equal(r.s, 400); ok("без монет не прокачать");
r = await call(10, "/api/refill"); assert.equal(r.s, 400); ok("без монет нельзя купить энергию");
raw.prepare("UPDATE users SET coins=10000 WHERE id=10").run();
r = await call(10, "/api/refill"); assert.equal(r.me.energy, 750); for (let i = 0; i < 4; i++) await call(10, "/api/refill");
r = await call(10, "/api/refill"); assert.equal(r.s, 400); ok("докупка энергии + дневной лимит");

// referrals
r = await call(20, "/api/state", {}, "ref_10"); assert.equal(r.me.coins, 2500); ok("приглашённый получил бонус");
const inv = raw.prepare("SELECT coins FROM users WHERE id=10").get().coins; const before = inv;
r = await call(20, "/api/state", {}, "ref_10"); const same = raw.prepare("SELECT coins FROM users WHERE id=10").get().coins; assert.equal(same, before); ok("повторный вход не даёт бонус");
r = await call(30, "/api/state", {}, "ref_30"); assert.equal(r.me.coins, 0); ok("сам себя пригласить нельзя");
r = await call(40, "/api/state", {}, "ref_999999"); assert.equal(r.me.coins, 0); ok("несуществующий пригласитель игнорируется");
const b0 = raw.prepare("SELECT coins FROM users WHERE id=10").get().coins;
r = await call(20, "/api/tap", { n: 20 }); assert.ok(r.accepted > 0);
raw.prepare("UPDATE users SET coins=coins WHERE id=10").run();
const b1 = raw.prepare("SELECT coins, ref_income FROM users WHERE id=10").get(); ok("доля с тапов друга: +" + (b1.coins - b0) + " (ref_income " + b1.ref_income + ")");
r = await call(10, "/api/friends"); assert.equal(r.count, 1); assert.ok(r.link.includes("ref_10")); ok("ссылка и список друзей");

// tasks (админ)
r = await call(10, "/api/admin/task", { action: "add", title: "x", reward: 10, url: "http://a" }); assert.equal(r.s, 403); ok("не-админ не создаёт задания");
r = await call(1, "/api/admin/task", { action: "add", title: "Сайт", reward: 1000, url: "https://example.com", wait: 20 }); assert.ok(r.ok);
r = await call(1, "/api/admin/task", { action: "add", title: "Канал", reward: 2000, kind: "tg_channel", chat: "@ch", url: "https://t.me/ch" }); assert.ok(r.ok);
const t = (await call(20, "/api/tasks")).tasks; const link = t.find((x) => x.title === "Сайт"), ch = t.find((x) => x.title === "Канал");
// БАГ ИЗ ЗАДАЧИ: монеты без выполнения
const c0 = raw.prepare("SELECT coins FROM users WHERE id=20").get().coins;
r = await call(20, "/api/task/claim", { id: link.id }); assert.equal(r.s, 400); ok("награда без перехода по ссылке НЕ даётся");
r = await call(20, "/api/task/start", { id: link.id }); assert.ok(r.ok);
r = await call(20, "/api/task/claim", { id: link.id }); assert.equal(r.s, 400); assert.ok(r.wait > 0); ok("сразу после перехода НЕ даётся (нужно ждать)");
raw.prepare("UPDATE task_starts SET started_at = started_at - 30000").run();
const c1 = raw.prepare("SELECT coins FROM users WHERE id=20").get().coins;
r = await call(20, "/api/task/claim", { id: link.id }); assert.ok(r.ok); assert.equal(raw.prepare("SELECT coins FROM users WHERE id=20").get().coins, c1 + 1000 + (r.levelUp ? r.levelUp.reward : 0)); ok("после ожидания награда выдана");
r = await call(20, "/api/task/claim", { id: link.id }); assert.equal(r.s, 409); ok("повторно забрать нельзя");
const results = await Promise.all([1, 2, 3, 4, 5].map(() => call(30, "/api/task/claim", { id: ch.id })));
assert.ok(results.every((x) => x.s === 400)); ok("подписка не подтверждена — награды нет");
tgMember = true;
const c2 = raw.prepare("SELECT coins FROM users WHERE id=30").get().coins;
const par = await Promise.all([1, 2, 3, 4, 5].map(() => call(30, "/api/task/claim", { id: ch.id })));
assert.equal(par.filter((x) => x.ok).length, 1); assert.ok(raw.prepare("SELECT coins FROM users WHERE id=30").get().coins - c2 >= 2000 && raw.prepare("SELECT coins FROM users WHERE id=30").get().coins - c2 <= 2000 + 5000); ok("параллельные клеймы: награда ровно один раз");

// achievements
r = await call(30, "/api/ach"); assert.ok(r.list.length > 5);
r = await call(30, "/api/ach/claim", { id: "earn1" }); assert.equal(r.s, 400); ok("достижение без условия не выдаётся");
raw.prepare("UPDATE users SET total_earned=10000 WHERE id=30").run();
const a0 = raw.prepare("SELECT coins FROM users WHERE id=30").get().coins;
r = await call(30, "/api/ach/claim", { id: "earn1" }); assert.ok(r.ok); assert.equal(raw.prepare("SELECT coins FROM users WHERE id=30").get().coins, a0 + 1000); ok("10 000 заработано → +1 000");
r = await call(30, "/api/ach/claim", { id: "earn1" }); assert.equal(r.s, 409); ok("достижение дважды не берётся");

// levels
raw.prepare("UPDATE users SET total_earned=5000, level_claimed=1, coins=0 WHERE id=40").run();
r = await call(40, "/api/state"); assert.equal(r.me.level, 3); assert.equal(r.levelUp.reward, 500 * 2 + 500 * 3); ok("уровни: бонус за 2 и 3 уровень");
r = await call(40, "/api/state"); assert.equal(r.levelUp, null); ok("бонус за уровень один раз");

// daily
r = await call(40, "/api/daily"); assert.ok(r.ok); r = await call(40, "/api/daily"); assert.equal(r.s, 400); ok("ежедневная награда раз в день");
// top
r = await call(40, "/api/top"); assert.ok(r.top.length >= 4); ok("топ");
// webhook
r = await worker.fetch(new Request("https://x/webhook", { method: "POST", body: "{}" }), env); assert.equal(r.status, 403); ok("webhook без секрета закрыт");
const secret = crypto.createHash("sha256").update(TOKEN + ":webhook").digest("hex");
r = await worker.fetch(new Request("https://x/webhook", { method: "POST", headers: { "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify({ message: { text: "/start ref_10", chat: { id: 5 } } }) }), env); assert.equal(r.status, 200); ok("webhook с верным секретом работает");
r = await worker.fetch(new Request("https://x/setup"), env); assert.equal(r.status, 200); ok("/setup ставит вебхук и кнопку меню");
console.log("\nВСЕ ТЕСТЫ ПРОЙДЕНЫ:", n);
