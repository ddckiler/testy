import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { join } from "node:path";

import { getDb } from "@/server/db";
import { getSigningKey } from "@/server/keys";
import { applyMigrations } from "@/server/migrate";
import { dbFile } from "@/server/paths";

import { createPupilApp } from "./routes";

/**
 * Сервер учня раз на 10 с пише «живий». Якщо після перезапуску (зникло світло,
 * закрили кришку) пропуск довший за 30 с, кінець відкритих тестів зсуваємо на
 * весь простій: учні не мають втрачати час, поки сервер не працював.
 */
async function heartbeat(db: Awaited<ReturnType<typeof getDb>>) {
  const KEY = "pupil_heartbeat";
  const now = new Date();
  const last = await db.setting.findUnique({ where: { key: KEY } });
  const gap = last ? now.getTime() - new Date(last.value).getTime() : 0;
  if (gap > 30_000) {
    const open = await db.session.findMany({ where: { status: "open", endsAt: { not: null } } });
    for (const s of open) await db.session.update({ where: { id: s.id }, data: { endsAt: new Date(s.endsAt!.getTime() + gap) } });
    if (open.length) console.log(`pupil: сервер не працював ${Math.round(gap / 1000)} с — кінець ${open.length} тестів зсунуто`);
  }
  // Сон ноутбука (закрили кришку) не перезапускає процес — пропуск ловимо й між ударами серця.
  let prevBeat = Date.now();
  const beat = async () => {
    const t = Date.now();
    const pause = t - prevBeat;
    prevBeat = t;
    if (pause > 30_000) {
      const open = await db.session.findMany({ where: { status: "open", endsAt: { not: null } } }).catch(() => []);
      for (const s of open) await db.session.update({ where: { id: s.id }, data: { endsAt: new Date(s.endsAt!.getTime() + pause) } }).catch(() => undefined);
      if (open.length) console.log(`pupil: пауза ${Math.round(pause / 1000)} с — кінець ${open.length} тестів зсунуто`);
    }
    await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value: new Date(t).toISOString() }, update: { value: new Date(t).toISOString() } }).catch(() => undefined);
  };
  await beat();
  setInterval(() => void beat(), 10_000).unref();
}

/**
 * Сервер учня: єдиний процес, що слухає мережу класу (0.0.0.0).
 * Тут немає жодної вчительської дії. Сторінка й файли — лише свої,
 * CSP забороняє будь-що з інших адрес.
 */
async function main() {
  applyMigrations(dbFile(), process.env.TESTY_MIGRATIONS ?? "prisma/migrations");
  const db = await getDb();
  const key = await getSigningKey(db);
  await heartbeat(db);
  const root = process.env.TESTY_PUPIL_STATIC ?? join(process.cwd(), "dist", "pupil");
  const port = Number(process.env.TESTY_PUPIL_PORT ?? 8080);

  const app = new Hono();
  app.use("*", async (c, next) => {
    await next();
    c.header("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    if (c.req.path.startsWith("/api/")) c.header("Cache-Control", "no-store");
  });
  // Будь-який пристрій у мережі класу може слати запити: великі тіла відкидаємо одразу.
  app.use("/api/*", bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: "too-large", message: "Задовга відповідь." }, 413) }));
  app.route("/", createPupilApp({ db, key, clientIp: (c) => getConnInfo(c).remote.address ?? "unknown" }));
  app.use("/*", serveStatic({ root }));
  app.get("*", serveStatic({ path: join(root, "index.html") }));

  serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, (info) => console.log(`pupil: http://0.0.0.0:${info.port}`));
}

void main();
