// AD PLATFORM — кликер (Cloudflare Worker + D1).
// Один файл. Интерфейс и картинка вшиваются сборкой (build.py).
const HTML = /*__HTML__*/ "";
const HERO_B64 = /*__HERO__*/ "";
const FACE_B64 = /*__FACE__*/ "";
const CHAR_B64 = /*__CHAR__*/ "";

// ───────────────────────── Настройки игры ─────────────────────────
const TAP = { base: 200, g: 2.0, max: 15 }; // сила тапа: +1 монета за уровень
const ENERGY = { base: 150, g: 1.8, max: 15 }; // максимум энергии: +250 за уровень
const REGEN = { base: 300, g: 2.2, max: 10 }; // восстановление: +1 энергия/сек за уровень
const BASE_ENERGY = 500;
const ENERGY_STEP = 250;
const REFILL_COST = 250; // докупить энергию до максимума
const REFILL_PER_DAY = 5;
const DAILY_BASE = 100; // ежедневная награда = 100 × серия (до 10)
const REF_BONUS = 2500; // и пригласившему, и приглашённому
const REF_SHARE = 0.05; // 5% от заработка друга тапами пригласившему
const MAX_TPS = 14; // потолок тапов в секунду (защита от автокликера)
const LEVELS = [0, 1000, 5000, 15000, 40000, 100000, 250000, 600000, 1500000, 4000000, 10000000, 25000000, 60000000, 150000000, 400000000];
const LEVEL_NAMES = ["Новичок", "Рекламщик", "Таргетолог", "Менеджер", "Маркетолог", "Стратег", "Профи", "Эксперт", "Директор", "Магнат", "Легенда", "Титан", "Гуру", "Босс", "Бог рекламы"];
const LEVEL_REWARD = 500; // за достижение уровня N: 500 × N монет

const ACH = [
  { id: "taps1", t: "Разогрев", d: "Сделай 1 000 тапов", m: "taps", goal: 1000, r: 500 },
  { id: "taps2", t: "Пальцы в огне", d: "Сделай 10 000 тапов", m: "taps", goal: 10000, r: 3000 },
  { id: "taps3", t: "Машина", d: "Сделай 100 000 тапов", m: "taps", goal: 100000, r: 20000 },
  { id: "earn1", t: "Первые 10 тысяч", d: "Заработай 10 000 монет", m: "earned", goal: 10000, r: 1000 },
  { id: "earn2", t: "Сто тысяч", d: "Заработай 100 000 монет", m: "earned", goal: 100000, r: 10000 },
  { id: "earn3", t: "Миллионер", d: "Заработай 1 000 000 монет", m: "earned", goal: 1000000, r: 100000 },
  { id: "fr1", t: "Не один", d: "Пригласи 1 друга", m: "friends", goal: 1, r: 1000 },
  { id: "fr2", t: "Команда", d: "Пригласи 5 друзей", m: "friends", goal: 5, r: 7000 },
  { id: "fr3", t: "Свой отдел", d: "Пригласи 25 друзей", m: "friends", goal: 25, r: 50000 },
  { id: "tk1", t: "Первое задание", d: "Выполни 1 задание", m: "tasks", goal: 1, r: 500 },
  { id: "tk2", t: "Исполнитель", d: "Выполни 10 заданий", m: "tasks", goal: 10, r: 5000 },
  { id: "up1", t: "Прокачка", d: "Суммарно 5 уровней улучшений", m: "upg", goal: 5, r: 1000 },
  { id: "up2", t: "Тюнинг", d: "Суммарно 20 уровней улучшений", m: "upg", goal: 20, r: 10000 },
];

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, username TEXT, first_name TEXT, created_at INTEGER NOT NULL,
    coins INTEGER NOT NULL DEFAULT 0, total_earned INTEGER NOT NULL DEFAULT 0, taps_total INTEGER NOT NULL DEFAULT 0,
    energy REAL NOT NULL DEFAULT 500, energy_ts INTEGER NOT NULL DEFAULT 0, last_tap_ts INTEGER NOT NULL DEFAULT 0,
    tap_lvl INTEGER NOT NULL DEFAULT 0, energy_lvl INTEGER NOT NULL DEFAULT 0, regen_lvl INTEGER NOT NULL DEFAULT 0,
    level_claimed INTEGER NOT NULL DEFAULT 1, ref_by INTEGER, ref_income INTEGER NOT NULL DEFAULT 0,
    refill_day INTEGER NOT NULL DEFAULT 0, refill_cnt INTEGER NOT NULL DEFAULT 0,
    daily_day INTEGER NOT NULL DEFAULT 0, streak INTEGER NOT NULL DEFAULT 0, banned INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS idx_users_ref ON users(ref_by)`,
  `CREATE INDEX IF NOT EXISTS idx_users_earned ON users(total_earned)`,
  `CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, descr TEXT, reward INTEGER NOT NULL,
    kind TEXT NOT NULL DEFAULT 'link', url TEXT, chat TEXT, wait_sec INTEGER NOT NULL DEFAULT 20,
    active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS task_starts (user_id INTEGER NOT NULL, task_id INTEGER NOT NULL, started_at INTEGER NOT NULL, PRIMARY KEY (user_id, task_id))`,
  `CREATE TABLE IF NOT EXISTS task_claims (user_id INTEGER NOT NULL, task_id INTEGER NOT NULL, claimed_at INTEGER NOT NULL, PRIMARY KEY (user_id, task_id))`,
  `CREATE TABLE IF NOT EXISTS ach_claims (user_id INTEGER NOT NULL, ach_id TEXT NOT NULL, claimed_at INTEGER NOT NULL, PRIMARY KEY (user_id, ach_id))`,
];

// ───────────────────────── Вспомогательное ─────────────────────────
const enc = new TextEncoder();
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
const bad = (status, message, extra) => { throw new HttpError(status, message, extra); };

const cost = (c, lvl) => Math.floor(c.base * Math.pow(c.g, lvl));
const maxEnergy = (u) => BASE_ENERGY + ENERGY_STEP * u.energy_lvl;
const regenPerSec = (u) => 1 + u.regen_lvl;
const tapPower = (u) => 1 + u.tap_lvl;
const levelOf = (earned) => { let l = 1; for (let i = 0; i < LEVELS.length; i++) if (earned >= LEVELS[i]) l = i + 1; return l; };
const energyNow = (u, now) => Math.min(maxEnergy(u), u.energy + Math.max(0, (now - u.energy_ts) / 1000) * regenPerSec(u));
const dayOf = (now) => Math.floor(now / 864e5);

let schemaReady = null;
async function ensureSchema(env) {
  if (!schemaReady) schemaReady = env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s))).catch((e) => { schemaReady = null; throw e; });
  await schemaReady;
}
const getUser = (env, id) => env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
const run = async (env, sql, ...args) => (await env.DB.prepare(sql).bind(...args).run()).meta.changes;
const adminIds = (env) => String(env.ADMIN_IDS || "").split(",").map((x) => Number(x.trim())).filter(Boolean);

async function hmac(key, data) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}
const hex = (buf) => [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// Проверка подписи Telegram Mini App (initData).
async function authenticate(request, env) {
  if (env.DEV === "1") {
    const dev = request.headers.get("x-dev-user");
    if (dev) { try { const u = JSON.parse(dev); if (u && u.id) return { user: u, startParam: null }; } catch {} }
  }
  const h = request.headers.get("authorization") || "";
  if (!h.startsWith("tma ")) bad(401, "Откройте игру из Telegram");
  if (!env.BOT_TOKEN) bad(500, "На сервере не задан BOT_TOKEN");
  const params = new URLSearchParams(h.slice(4));
  const hash = params.get("hash");
  if (!hash) bad(401, "Нет подписи");
  params.delete("hash");
  const checkString = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = await hmac(enc.encode("WebAppData"), enc.encode(env.BOT_TOKEN));
  const sig = hex(await hmac(secret, enc.encode(checkString)));
  if (!safeEqual(sig, hash)) bad(401, "Неверная подпись");
  if (Date.now() / 1000 - Number(params.get("auth_date") || 0) > 86400) bad(401, "Сессия устарела, откройте игру заново");
  let user;
  try { user = JSON.parse(params.get("user") || "null"); } catch {}
  if (!user || !user.id) bad(401, "Нет пользователя");
  return { user, startParam: params.get("start_param") };
}

// Регистрация + реферальный бонус (один раз, самому себе нельзя).
async function ensureUser(env, tgUser, refRaw, now) {
  let u = await getUser(env, tgUser.id);
  if (u) {
    if (u.username !== (tgUser.username || null) || u.first_name !== (tgUser.first_name || null))
      await run(env, "UPDATE users SET username=?, first_name=? WHERE id=?", tgUser.username || null, tgUser.first_name || null, tgUser.id);
    return u;
  }
  let refBy = null;
  const m = /^ref_(\d{1,15})$/.exec(String(refRaw || ""));
  if (m && Number(m[1]) !== tgUser.id) {
    const inviter = await getUser(env, Number(m[1]));
    if (inviter) refBy = inviter.id;
  }
  const bonus = refBy ? REF_BONUS : 0;
  const ins = await run(
    env,
    "INSERT OR IGNORE INTO users (id, username, first_name, created_at, coins, energy, energy_ts, ref_by) VALUES (?,?,?,?,?,?,?,?)",
    tgUser.id, tgUser.username || null, tgUser.first_name || null, now, bonus, BASE_ENERGY, now, refBy
  );
  if (ins && refBy) await run(env, "UPDATE users SET coins = coins + ? WHERE id = ?", REF_BONUS, refBy);
  return getUser(env, tgUser.id);
}

// Награда за новые уровни выдаётся автоматически.
async function settleLevel(env, id) {
  const u = await getUser(env, id);
  const lv = levelOf(u.total_earned);
  if (lv <= u.level_claimed) return { u, levelUp: null };
  let reward = 0;
  for (let l = u.level_claimed + 1; l <= lv; l++) reward += LEVEL_REWARD * l;
  const ch = await run(env, "UPDATE users SET coins = coins + ?, level_claimed = ? WHERE id = ? AND level_claimed = ?", reward, lv, id, u.level_claimed);
  return { u: await getUser(env, id), levelUp: ch ? { level: lv, name: LEVEL_NAMES[lv - 1], reward } : null };
}

function view(u, env, now) {
  const lv = levelOf(u.total_earned);
  const day = dayOf(now);
  const refillsToday = u.refill_day === day ? u.refill_cnt : 0;
  return {
    id: u.id,
    name: u.first_name || u.username || "Игрок",
    coins: u.coins,
    energy: Math.floor(energyNow(u, now)),
    maxEnergy: maxEnergy(u),
    regen: regenPerSec(u),
    power: tapPower(u),
    level: lv,
    levelName: LEVEL_NAMES[lv - 1],
    levelFrom: LEVELS[lv - 1],
    levelTo: lv < LEVELS.length ? LEVELS[lv] : null,
    totalEarned: u.total_earned,
    taps: u.taps_total,
    lvls: { tap: u.tap_lvl, energy: u.energy_lvl, regen: u.regen_lvl },
    maxLvls: { tap: TAP.max, energy: ENERGY.max, regen: REGEN.max },
    costs: {
      tap: u.tap_lvl >= TAP.max ? null : cost(TAP, u.tap_lvl),
      energy: u.energy_lvl >= ENERGY.max ? null : cost(ENERGY, u.energy_lvl),
      regen: u.regen_lvl >= REGEN.max ? null : cost(REGEN, u.regen_lvl),
    },
    refill: { cost: REFILL_COST, left: Math.max(0, REFILL_PER_DAY - refillsToday), perDay: REFILL_PER_DAY },
    daily: { ready: u.daily_day < day, streak: u.daily_day === day - 1 || u.daily_day === day ? u.streak : 0, reward: DAILY_BASE * Math.min(u.daily_day === day - 1 ? u.streak + 1 : 1, 10) },
    refIncome: u.ref_income,
    admin: adminIds(env).includes(u.id),
    refBonus: REF_BONUS,
    refShare: Math.round(REF_SHARE * 100),
    now,
  };
}

// ───────────────────────── Действия ─────────────────────────
async function actTap(env, id, body, now) {
  let n = Math.floor(Number(body.n));
  if (!(n > 0)) bad(400, "Нет тапов");
  n = Math.min(n, 300);
  for (let attempt = 0; attempt < 4; attempt++) {
    const u = await getUser(env, id);
    const energy = energyNow(u, now);
    const since = Math.min(10000, Math.max(0, now - (u.last_tap_ts || 0)));
    const rateCap = Math.floor((since / 1000) * MAX_TPS) + 20;
    const taps = Math.max(0, Math.min(n, Math.floor(energy), rateCap));
    const gain = taps * tapPower(u);
    const ch = await run(
      env,
      "UPDATE users SET coins = coins + ?, total_earned = total_earned + ?, taps_total = taps_total + ?, energy = ?, energy_ts = ?, last_tap_ts = CASE WHEN ? > 0 THEN ? ELSE last_tap_ts END WHERE id = ? AND energy_ts = ?",
      gain, gain, taps, energy - taps, now, taps, now, id, u.energy_ts
    );
    if (!ch) continue; // параллельный запрос — пробуем ещё раз
    if (u.ref_by && gain > 0) {
      const share = Math.floor(gain * REF_SHARE);
      if (share > 0) await run(env, "UPDATE users SET coins = coins + ?, ref_income = ref_income + ? WHERE id = ?", share, share, u.ref_by);
    }
    const s = await settleLevel(env, id);
    return { ok: true, accepted: taps, me: view(s.u, env, now), levelUp: s.levelUp };
  }
  bad(409, "Слишком много запросов, попробуйте ещё раз");
}

const UPG = { tap: [TAP, "tap_lvl"], energy: [ENERGY, "energy_lvl"], regen: [REGEN, "regen_lvl"] };
async function actUpgrade(env, id, body, now) {
  const spec = UPG[body.kind];
  if (!spec) bad(400, "Неизвестное улучшение");
  const [cfg, col] = spec;
  const u = await getUser(env, id);
  const lvl = u[col];
  if (lvl >= cfg.max) bad(400, "Максимальный уровень");
  const price = cost(cfg, lvl);
  if (u.coins < price) bad(400, "Не хватает монет");
  const energy = energyNow(u, now); // фиксируем энергию до смены параметров
  const ch = await run(
    env,
    `UPDATE users SET coins = coins - ?, ${col} = ${col} + 1, energy = ?, energy_ts = ? WHERE id = ? AND ${col} = ? AND coins >= ? AND energy_ts = ?`,
    price, energy, now, id, lvl, price, u.energy_ts
  );
  if (!ch) bad(409, "Не получилось, попробуйте ещё раз");
  return { ok: true, me: view(await getUser(env, id), env, now) };
}

async function actRefill(env, id, now) {
  const u = await getUser(env, id);
  const day = dayOf(now);
  const cnt = u.refill_day === day ? u.refill_cnt : 0;
  if (cnt >= REFILL_PER_DAY) bad(400, "Лимит докупок энергии на сегодня исчерпан");
  if (u.coins < REFILL_COST) bad(400, "Не хватает монет");
  const ch = await run(
    env,
    "UPDATE users SET coins = coins - ?, energy = ?, energy_ts = ?, refill_day = ?, refill_cnt = ? WHERE id = ? AND coins >= ? AND energy_ts = ? AND refill_day = ? AND refill_cnt = ?",
    REFILL_COST, maxEnergy(u), now, day, cnt + 1, id, REFILL_COST, u.energy_ts, u.refill_day, u.refill_cnt
  );
  if (!ch) bad(409, "Не получилось, попробуйте ещё раз");
  return { ok: true, me: view(await getUser(env, id), env, now) };
}

async function actDaily(env, id, now) {
  const u = await getUser(env, id);
  const day = dayOf(now);
  if (u.daily_day >= day) bad(400, "Сегодня награда уже получена");
  const streak = u.daily_day === day - 1 ? u.streak + 1 : 1;
  const reward = DAILY_BASE * Math.min(streak, 10);
  const ch = await run(env, "UPDATE users SET coins = coins + ?, daily_day = ?, streak = ? WHERE id = ? AND daily_day = ?", reward, day, streak, id, u.daily_day);
  if (!ch) bad(409, "Награда уже получена");
  return { ok: true, reward, me: view(await getUser(env, id), env, now) };
}

async function listTasks(env, id) {
  const rows = await env.DB.prepare(
    `SELECT t.id, t.title, t.descr, t.reward, t.kind, t.url, t.wait_sec,
            (SELECT 1 FROM task_claims c WHERE c.user_id = ? AND c.task_id = t.id) AS done,
            (SELECT started_at FROM task_starts s WHERE s.user_id = ? AND s.task_id = t.id) AS started
       FROM tasks t WHERE t.active = 1 ORDER BY t.id DESC LIMIT 100`
  ).bind(id, id).all();
  return rows.results.map((t) => ({ ...t, done: !!t.done }));
}

async function actTaskStart(env, id, body, now) {
  const t = await env.DB.prepare("SELECT * FROM tasks WHERE id = ? AND active = 1").bind(Number(body.id)).first();
  if (!t) bad(404, "Задание не найдено");
  const done = await env.DB.prepare("SELECT 1 AS x FROM task_claims WHERE user_id = ? AND task_id = ?").bind(id, t.id).first();
  if (done) bad(409, "Задание уже выполнено");
  await run(env, "INSERT OR IGNORE INTO task_starts (user_id, task_id, started_at) VALUES (?,?,?)", id, t.id, now);
  const s = await env.DB.prepare("SELECT started_at FROM task_starts WHERE user_id = ? AND task_id = ?").bind(id, t.id).first();
  return { ok: true, url: t.url, started: s.started_at, wait: t.wait_sec };
}

async function isChannelMember(env, chat, userId) {
  if (!env.BOT_TOKEN) return { ok: false, error: "no-token" };
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/getChatMember?chat_id=${encodeURIComponent(chat)}&user_id=${userId}`, { signal: AbortSignal.timeout(8000) });
    const j = await r.json();
    if (!j.ok) return { ok: false, error: j.description || "tg-error" };
    const st = j.result.status;
    return { ok: true, member: st === "member" || st === "administrator" || st === "creator" || (st === "restricted" && j.result.is_member) };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

async function actTaskClaim(env, id, body, now) {
  const t = await env.DB.prepare("SELECT * FROM tasks WHERE id = ? AND active = 1").bind(Number(body.id)).first();
  if (!t) bad(404, "Задание не найдено");
  const done = await env.DB.prepare("SELECT 1 AS x FROM task_claims WHERE user_id = ? AND task_id = ?").bind(id, t.id).first();
  if (done) bad(409, "Награда за это задание уже получена");
  if (t.kind === "tg_channel") {
    if (!t.chat) bad(500, "У задания не указан канал");
    const r = await isChannelMember(env, t.chat, id);
    if (!r.ok) bad(502, "Не удалось проверить подписку. Сообщите администратору: бот должен быть админом канала.");
    if (!r.member) bad(400, "Подписка не найдена. Подпишитесь на канал и нажмите «Проверить» ещё раз.");
  } else {
    const s = await env.DB.prepare("SELECT started_at FROM task_starts WHERE user_id = ? AND task_id = ?").bind(id, t.id).first();
    if (!s) bad(400, "Сначала откройте задание по кнопке «Перейти»");
    const left = Math.ceil((s.started_at + t.wait_sec * 1000 - now) / 1000);
    if (left > 0) bad(400, `Подождите ещё ${left} сек.`, { wait: left });
  }
  // Сначала запись о выполнении (уникальный ключ), потом начисление — двойной клейм невозможен.
  const ins = await run(env, "INSERT OR IGNORE INTO task_claims (user_id, task_id, claimed_at) VALUES (?,?,?)", id, t.id, now);
  if (!ins) bad(409, "Награда за это задание уже получена");
  await run(env, "UPDATE users SET coins = coins + ?, total_earned = total_earned + ? WHERE id = ?", t.reward, t.reward, id);
  const s2 = await settleLevel(env, id);
  return { ok: true, reward: t.reward, me: view(s2.u, env, now), levelUp: s2.levelUp };
}

async function achProgress(env, u) {
  const friends = (await env.DB.prepare("SELECT COUNT(*) AS c FROM users WHERE ref_by = ?").bind(u.id).first()).c;
  const tasks = (await env.DB.prepare("SELECT COUNT(*) AS c FROM task_claims WHERE user_id = ?").bind(u.id).first()).c;
  return { taps: u.taps_total, earned: u.total_earned, friends, tasks, upg: u.tap_lvl + u.energy_lvl + u.regen_lvl };
}
async function listAch(env, id) {
  const u = await getUser(env, id);
  const prog = await achProgress(env, u);
  const claimed = new Set((await env.DB.prepare("SELECT ach_id FROM ach_claims WHERE user_id = ?").bind(id).all()).results.map((r) => r.ach_id));
  return ACH.map((a) => ({ id: a.id, title: a.t, desc: a.d, goal: a.goal, reward: a.r, progress: Math.min(prog[a.m], a.goal), claimed: claimed.has(a.id) }));
}
async function actAchClaim(env, id, body, now) {
  const a = ACH.find((x) => x.id === body.id);
  if (!a) bad(404, "Достижение не найдено");
  const u = await getUser(env, id);
  const prog = await achProgress(env, u);
  if (prog[a.m] < a.goal) bad(400, "Условие ещё не выполнено");
  const ins = await run(env, "INSERT OR IGNORE INTO ach_claims (user_id, ach_id, claimed_at) VALUES (?,?,?)", id, a.id, now);
  if (!ins) bad(409, "Награда уже получена");
  await run(env, "UPDATE users SET coins = coins + ? WHERE id = ?", a.r, id);
  return { ok: true, reward: a.r, me: view(await getUser(env, id), env, now) };
}

async function listFriends(env, id) {
  const rows = (await env.DB.prepare("SELECT first_name, username, total_earned FROM users WHERE ref_by = ? ORDER BY total_earned DESC LIMIT 50").bind(id).all()).results;
  const count = (await env.DB.prepare("SELECT COUNT(*) AS c FROM users WHERE ref_by = ?").bind(id).first()).c;
  let link = null;
  if (env.BOT_USERNAME && env.APP_SHORT_NAME) link = `https://t.me/${env.BOT_USERNAME}/${env.APP_SHORT_NAME}?startapp=ref_${id}`;
  else if (env.BOT_USERNAME) link = `https://t.me/${env.BOT_USERNAME}?start=ref_${id}`;
  return { count, link, friends: rows.map((r) => ({ name: r.first_name || r.username || "Игрок", earned: r.total_earned })) };
}
async function listTop(env, id) {
  const rows = (await env.DB.prepare("SELECT id, first_name, username, total_earned FROM users WHERE banned = 0 ORDER BY total_earned DESC LIMIT 20").all()).results;
  return rows.map((r, i) => ({ place: i + 1, name: r.first_name || r.username || "Игрок", earned: r.total_earned, me: r.id === id }));
}

async function actAdmin(env, id, path, body, now) {
  if (!adminIds(env).includes(id)) bad(403, "Только для админа");
  if (path === "/api/admin/task") {
    if (body.action === "add") {
      const title = String(body.title || "").trim().slice(0, 80);
      const reward = Math.floor(Number(body.reward));
      const kind = body.kind === "tg_channel" ? "tg_channel" : "link";
      const url = String(body.url || "").trim().slice(0, 300);
      const chat = String(body.chat || "").trim().slice(0, 100);
      const wait = Math.max(5, Math.min(600, Math.floor(Number(body.wait) || 20)));
      if (!title || !(reward > 0 && reward <= 1e7)) bad(400, "Укажите название и награду (1…10 000 000)");
      if (!/^https?:\/\//i.test(url)) bad(400, "Ссылка должна начинаться с http:// или https://");
      if (kind === "tg_channel" && !chat) bad(400, "Для подписки укажите канал, например @mychannel");
      await run(env, "INSERT INTO tasks (title, descr, reward, kind, url, chat, wait_sec, created_at) VALUES (?,?,?,?,?,?,?,?)", title, String(body.descr || "").slice(0, 200), reward, kind, url, chat, wait, now);
      return { ok: true };
    }
    if (body.action === "toggle") { await run(env, "UPDATE tasks SET active = 1 - active WHERE id = ?", Number(body.id)); return { ok: true }; }
    if (body.action === "delete") { await run(env, "DELETE FROM tasks WHERE id = ?", Number(body.id)); return { ok: true }; }
    bad(400, "Неизвестное действие");
  }
  if (path === "/api/admin/stats") {
    const c = async (sql) => (await env.DB.prepare(sql).first()).c;
    return { ok: true, users: await c("SELECT COUNT(*) AS c FROM users"), refs: await c("SELECT COUNT(*) AS c FROM users WHERE ref_by IS NOT NULL"), claims: await c("SELECT COUNT(*) AS c FROM task_claims"), coins: await c("SELECT COALESCE(SUM(coins),0) AS c FROM users") };
  }
  if (path === "/api/admin/tasks") {
    const rows = (await env.DB.prepare("SELECT id, title, reward, kind, active FROM tasks ORDER BY id DESC LIMIT 100").all()).results;
    return { ok: true, tasks: rows };
  }
  bad(404, "Нет такого метода");
}

// ───────────────────────── Бот: /start ─────────────────────────
async function tgCall(env, method, body) {
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  return r.json();
}
// Секрет вебхука выводится из токена бота — отдельный секрет заводить не нужно.
async function webhookSecret(env) {
  if (!env.BOT_TOKEN) return null;
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(env.BOT_TOKEN + ":webhook"))));
}
async function handleSetup(env, origin) {
  if (!env.BOT_TOKEN) return new Response("Не задан секрет BOT_TOKEN в Cloudflare (Settings → Variables and Secrets).", { status: 500, headers: { "content-type": "text/plain; charset=utf-8" } });
  const a = await tgCall(env, "setWebhook", { url: origin + "/webhook", secret_token: await webhookSecret(env), allowed_updates: ["message"] });
  const b = await tgCall(env, "setChatMenuButton", { menu_button: { type: "web_app", text: "Играть", web_app: { url: origin + "/" } } });
  const ok = a.ok && b.ok;
  return new Response(ok ? "Готово ✅ Бот подключён. Откройте бота в Telegram и нажмите /start." : "Не получилось: " + JSON.stringify({ webhook: a.description, menu: b.description }), { status: ok ? 200 : 502, headers: { "content-type": "text/plain; charset=utf-8" } });
}
async function handleWebhook(request, env, origin) {
  const sec = await webhookSecret(env);
  if (!sec || request.headers.get("x-telegram-bot-api-secret-token") !== sec) return new Response("forbidden", { status: 403 });
  const upd = await request.json().catch(() => null);
  const m = upd && upd.message;
  if (m && m.text && m.text.startsWith("/start")) {
    const param = m.text.split(/\s+/)[1] || "";
    const url = origin + (/^ref_\d+$/.test(param) ? `/?ref=${param}` : "/");
    await tgCall(env, "sendMessage", {
      chat_id: m.chat.id,
      text: "👾 <b>AD PLATFORM</b>\nТапай, выполняй задания, зови друзей и прокачивай уровень!",
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "🎮 Играть", web_app: { url } }]] },
    });
  }
  return new Response("ok");
}

// ───────────────────────── Роутер ─────────────────────────
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    try {
      if (request.method === "GET" && (path === "/" || path === "/index.html"))
        return new Response(HTML, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
      if (request.method === "GET" && (path === "/hero.jpg" || path === "/face.jpg" || path === "/char.jpg")) {
        const bin = Uint8Array.from(atob(path === "/face.jpg" ? FACE_B64 : path === "/char.jpg" ? CHAR_B64 : HERO_B64), (c) => c.charCodeAt(0));
        return new Response(bin, { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=86400" } });
      }
      if (request.method === "GET" && path === "/setup") return await handleSetup(env, url.origin);
      if (request.method === "GET" && path === "/api/health") return json({ ok: true });
      if (request.method === "POST" && path === "/webhook") return await handleWebhook(request, env, url.origin);
      if (request.method === "POST" && path === "/api/admin/webhook") {
        await ensureSchema(env);
        const { user } = await authenticate(request, env);
        if (!adminIds(env).includes(user.id)) bad(403, "Только для админа");
        const r = await tgCall(env, "setWebhook", { url: url.origin + "/webhook", secret_token: await webhookSecret(env), allowed_updates: ["message"] });
        return json({ ok: !!r.ok, result: r });
      }
      if (request.method === "POST" && path.startsWith("/api/")) {
        await ensureSchema(env);
        const { user: tgUser, startParam } = await authenticate(request, env);
        const body = await request.json().catch(() => ({}));
        const now = Date.now();
        const u0 = await ensureUser(env, tgUser, startParam || body.ref, now);
        if (u0.banned) bad(403, "Аккаунт заблокирован");
        const id = u0.id;
        switch (path) {
          case "/api/state": { const s = await settleLevel(env, id); return json({ ok: true, me: view(s.u, env, now), levelUp: s.levelUp }); }
          case "/api/tap": return json(await actTap(env, id, body, now));
          case "/api/upgrade": return json(await actUpgrade(env, id, body, now));
          case "/api/refill": return json(await actRefill(env, id, now));
          case "/api/daily": return json(await actDaily(env, id, now));
          case "/api/tasks": return json({ ok: true, tasks: await listTasks(env, id) });
          case "/api/task/start": return json(await actTaskStart(env, id, body, now));
          case "/api/task/claim": return json(await actTaskClaim(env, id, body, now));
          case "/api/ach": return json({ ok: true, list: await listAch(env, id) });
          case "/api/ach/claim": return json(await actAchClaim(env, id, body, now));
          case "/api/friends": return json({ ok: true, ...(await listFriends(env, id)) });
          case "/api/top": return json({ ok: true, top: await listTop(env, id) });
          default:
            if (path.startsWith("/api/admin/")) return json(await actAdmin(env, id, path, body, now));
            return json({ ok: false, error: "Нет такого метода" }, 404);
        }
      }
      return new Response("Not found", { status: 404 });
    } catch (e) {
      if (e instanceof HttpError) return json({ ok: false, error: e.message, ...(e.extra || {}) }, e.status);
      console.error("ERR", e && e.stack || e);
      return json({ ok: false, error: "Ошибка сервера" }, 500);
    }
  },
};
