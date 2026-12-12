import http from "node:http";
import worker from "../worker.js";
import { fakeD1 } from "./harness.mjs";
const env = { DB: fakeD1(), DEV: "1", ADMIN_IDS: "1", BOT_USERNAME: "adbot", BOT_TOKEN: "x" };
http.createServer(async (q, s) => {
  const chunks = []; for await (const c of q) chunks.push(c);
  const r = await worker.fetch(new Request("http://localhost:8787" + q.url, { method: q.method, headers: q.headers, body: q.method === "POST" ? Buffer.concat(chunks) : undefined }), env);
  s.writeHead(r.status, Object.fromEntries(r.headers)); s.end(Buffer.from(await r.arrayBuffer()));
}).listen(8787);
