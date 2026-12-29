/**
 * Обмеження перебору PIN і пароля — чиста логіка без бази (з Зерна,
 * `src/lib/auth-throttle.ts`). Лічильник — у таблиці `AuthAttempt`.
 *
 * - PIN — 5 за 5 хв на учня: діти помиляються, але п'ятий промах поспіль — уже перебір.
 * - PIN_IP — 30 за 5 хв з одного пристрою мережі: так один телефон не переб'є PIN-и всього класу.
 * - DEVICE — 5 різних телефонів за 5 хв з однієї адреси під одне зайняте ім'я: інакше підібрали б чужий код.
 * - TEACHER — 5 за 15 хв на пароль вчителя.
 */
export type ThrottleKind = "PIN" | "PIN_IP" | "DEVICE" | "TEACHER";
export type ThrottleRule = { limit: number; windowMs: number };
const MINUTE = 60_000;

export const THROTTLE_RULES: Record<ThrottleKind, ThrottleRule> = {
  PIN: { limit: 5, windowMs: 5 * MINUTE },
  PIN_IP: { limit: 30, windowMs: 5 * MINUTE },
  DEVICE: { limit: 5, windowMs: 5 * MINUTE },
  TEACHER: { limit: 5, windowMs: 15 * MINUTE },
};

export type ThrottleState = { blocked: false } | { blocked: true; retryAfterMs: number };

/** `recentDesc` — моменти попередніх невдач цього ключа, від новішої до старішої. */
export function throttleState(recentDesc: Date[], rule: ThrottleRule, now: Date): ThrottleState {
  const inWindow = recentDesc.filter((at) => now.getTime() - at.getTime() < rule.windowMs);
  if (inWindow.length < rule.limit) return { blocked: false };
  const freesAt = inWindow[rule.limit - 1].getTime() + rule.windowMs;
  return { blocked: true, retryAfterMs: Math.max(0, freesAt - now.getTime()) };
}

export function throttleMessage(retryAfterMs: number): string {
  const minutes = Math.max(1, Math.ceil(retryAfterMs / MINUTE));
  return `Забагато невдалих спроб. Спробуй через ${minutes} хв.`;
}
