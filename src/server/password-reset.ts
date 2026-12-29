import { timingSafeEqual } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { dataDir } from "./paths";

/**
 * Забутий пароль: оболонка (значок «Ухилес27» біля годинника → «Скинути пароль») кладе
 * в теку даних одноразовий ключ і відкриває /login?reset=…. Зі сторінки входу без значка
 * пароль не скинути, а класи, тести й оцінки лишаються.
 */
const file = () => join(dataDir(), "password-reset.json");
const TTL_MS = 15 * 60_000;

export function resetTokenValid(token: string | undefined, now = Date.now()): boolean {
  if (!token) return false;
  try {
    const saved = JSON.parse(readFileSync(file(), "utf8")) as { token?: unknown; at?: unknown };
    if (typeof saved.token !== "string" || typeof saved.at !== "number" || now - saved.at > TTL_MS) return false;
    const a = Buffer.from(saved.token);
    const b = Buffer.from(token);
    return a.length >= 32 && a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export const consumeResetToken = () => rmSync(file(), { force: true });
