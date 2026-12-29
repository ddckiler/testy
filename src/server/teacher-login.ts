import { verifySecret } from "@/lib/auth/password";
import { THROTTLE_RULES, throttleMessage, throttleState } from "@/lib/auth/throttle";
import type { Db } from "@/server/db";

/** Пароль учителя з лімітом спроб. */
export async function checkTeacherPassword(db: Db, password: string, now = new Date()) {
  const rule = THROTTLE_RULES.TEACHER;
  const since = { gt: new Date(now.getTime() - rule.windowMs) };
  const recent = await db.authAttempt.findMany({ where: { kind: "TEACHER", key: "local", createdAt: since }, orderBy: { createdAt: "desc" }, take: rule.limit });
  const state = throttleState(recent.map((r) => r.createdAt), rule, now);
  if (state.blocked) return { error: throttleMessage(state.retryAfterMs) };
  // Спробу записуємо ДО перевірки: інакше пачка паралельних запитів пройшла б ліміт, поки scrypt рахує.
  const attempt = await db.authAttempt.create({ data: { kind: "TEACHER", key: "local", createdAt: now } });
  if ((await db.authAttempt.count({ where: { kind: "TEACHER", key: "local", createdAt: since } })) > rule.limit) return { error: throttleMessage(rule.windowMs) };
  const teacher = await db.teacher.findFirst({ orderBy: { createdAt: "asc" } });
  if (!teacher || !(await verifySecret(password, teacher.passwordHash))) return { error: "Неправильний пароль." };
  await db.authAttempt.deleteMany({ where: { id: attempt.id } });
  return { teacher };
}
