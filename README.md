# AD PLATFORM — кликер

Telegram Mini App: тапы, энергия, прокачка, уровни, достижения, задания (с проверкой), рефералка.
Cloudflare Worker + D1. Исходники: `src/`, сборка: `node build.js` → `worker.js` (его и деплоит Cloudflare).

Секреты (только в Cloudflare, тип Secret): `BOT_TOKEN`, `WEBHOOK_SECRET`. Переменные: `ADMIN_IDS` (id админов через запятую), `BOT_USERNAME`, `APP_SHORT_NAME` (необязательно).
