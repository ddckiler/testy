import { randomBytes } from "node:crypto";

import { deviceTag } from "@/lib/device-code";
import { pupilNeed, type Difficulty, type Level } from "@/lib/questions/levels";
import { isCorrect } from "@/lib/scoring/choice";
import { DEFAULT_GRADE_TABLE, isValidGradeTable, toGrade12 } from "@/lib/scoring/grade12";
import { buildVariant, type BankQ, type VariantItem } from "@/lib/variants/build";
import { factKeys, nearDuplicates } from "@/lib/variants/facts";

import type { Db } from "./db";
import { enqueue } from "./jobs";

function bankOf(questions: { bankPart: number; id: string; type: string; level: number; text: string; quote: string; answer: string }[]): BankQ[] {
  const facts = factKeys(questions);
  const near = nearDuplicates(questions);
  return questions.map((q) => ({ id: q.id, part: q.bankPart, type: q.type as BankQ["type"], level: q.level as Level, fact: facts.get(q.id), near: near.get(q.id) }));
}

/** Скільки разів кожне питання вже дісталося учням сесії — щоб новий варіант брав менш уживані. */
function usageOf(variants: string[]): Map<string, number> {
  const usage = new Map<string, number>();
  for (const v of variants) for (const item of JSON.parse(v) as VariantItem[]) usage.set(item.questionId, (usage.get(item.questionId) ?? 0) + 1);
  return usage;
}

/** Відлік 3-2-1 і «Почали!» між натиском учителя і першим питанням. */
export const COUNTDOWN_MS = 4000;

/**
 * Відкриває тест для класу: кожен учень одразу отримує свій варіант.
 * Тест ще не йде: учні збираються й чекають, доки вчитель не запустить його для всіх.
 */
export async function createSession(db: Db, input: { testId: string; classId: string; now?: Date; showGrade?: "immediately" | "after_review"; showAnswers?: "immediately" | "after_close"; joinMode?: "list" | "pin" }) {
  const now = input.now ?? new Date();
  const test = await db.test.findUniqueOrThrow({ where: { id: input.testId }, include: { questions: { where: { status: "active" } } } });
  const pupils = await db.pupil.findMany({ where: { classId: input.classId, removedAt: null }, orderBy: { position: "asc" } });
  const session = await db.session.create({
    data: { testId: test.id, classId: input.classId, openedAt: now, showGrade: input.showGrade ?? "immediately", showAnswers: input.showAnswers ?? "immediately", joinMode: input.joinMode ?? "list", gradeTable: (await db.setting.findUnique({ where: { key: "grade_table" } }))?.value ?? "[]" },
  });
  const need = pupilNeed(test.choicePerPupil, test.writtenPerPupil, test.difficulty as Difficulty);
  const bank = bankOf(test.questions);
  const usage = new Map<string, number>();
  await db.attempt.createMany({
    data: pupils.map((p) => {
      const seed = `${randomBytes(8).toString("hex")}:${session.id}:${p.id}`;
      return { sessionId: session.id, pupilId: p.id, seed, variant: JSON.stringify(buildVariant(bank, need, seed, usage)) };
    }),
  });
  return session;
}

/**
 * Учитель запускає тест для всіх: питання учні бачать з `startsAt`,
 * а до того — однаковий відлік на проєкторі й телефонах. Час тесту рахується від старту.
 * Повторний натиск нічого не змінює.
 */
export async function startSessionForAll(db: Db, sessionId: string, now = new Date()) {
  const s = await db.session.findUniqueOrThrow({ where: { id: sessionId }, include: { test: true } });
  if (s.status !== "open" || s.startsAt) return s;
  const startsAt = new Date(now.getTime() + COUNTDOWN_MS);
  const endsAt = s.test.timeLimitMin ? new Date(startsAt.getTime() + s.test.timeLimitMin * 60_000) : null;
  const { count } = await db.session.updateMany({ where: { id: sessionId, startsAt: null }, data: { startsAt, endsAt } });
  if (count) await db.attempt.updateMany({ where: { sessionId, status: "ready", deviceId: { not: null } }, data: { status: "in_progress", startedAt: startsAt } });
  return db.session.findUniqueOrThrow({ where: { id: sessionId }, include: { test: true } });
}

/**
 * Учень з іншого телефона (сів старий, зайняли його ім'я): учитель дозволяє — старий телефон більше не діє.
 * `tag` — відбиток телефона, код якого бачив учитель: якщо тим часом попросився інший телефон, нічого не міняємо.
 */
export async function allowPendingDevice(db: Db, key: Uint8Array, attemptId: string, tag: string, now = new Date()) {
  const a = await db.attempt.findUniqueOrThrow({ where: { id: attemptId } });
  if (!a.pendingDeviceId || deviceTag(key, a.id, a.pendingDeviceId) !== tag) return a;
  await db.attempt.updateMany({ where: { id: a.id, pendingDeviceId: a.pendingDeviceId }, data: { deviceId: a.pendingDeviceId, pendingDeviceId: null, joinedAt: a.joinedAt ?? now } });
  return db.attempt.findUniqueOrThrow({ where: { id: a.id } });
}

/**
 * Учитель «викидає» учня зі збору чи уроку (хтось натиснув чуже ім'я): телефон
 * повертається до списку імен, а ім'я знову вільне. Відповіді, якщо вже були, лишаються.
 */
export async function releaseAttempt(db: Db, attemptId: string) {
  const a = await db.attempt.findUniqueOrThrow({ where: { id: attemptId } });
  return db.attempt.update({ where: { id: a.id }, data: { deviceId: null, pendingDeviceId: null, ...(a.status === "ready" ? { joinedAt: null } : {}) } });
}

/** Учня додали в клас уже після запуску — варіант складаємо на місці, з урахуванням виданих. */
export async function ensureAttempt(db: Db, sessionId: string, pupilId: string) {
  const existing = await db.attempt.findUnique({ where: { sessionId_pupilId: { sessionId, pupilId } } });
  if (existing) return existing;
  const session = await db.session.findUniqueOrThrow({ where: { id: sessionId }, include: { test: { include: { questions: { where: { status: "active" } } } }, attempts: { select: { variant: true } } } });
  const t = session.test;
  const seed = `${randomBytes(8).toString("hex")}:${sessionId}:${pupilId}`;
  const variant = buildVariant(bankOf(t.questions), pupilNeed(t.choicePerPupil, t.writtenPerPupil, t.difficulty as Difficulty), seed, usageOf(session.attempts.map((a) => a.variant)));
  return db.attempt.create({ data: { sessionId, pupilId, seed, variant: JSON.stringify(variant) } });
}

export function gradeTableOf(json: string): readonly number[] {
  try {
    const table = JSON.parse(json) as number[];
    return isValidGradeTable(table) ? table : DEFAULT_GRADE_TABLE;
  } catch {
    return DEFAULT_GRADE_TABLE;
  }
}

/**
 * Здача спроби: вибір перевіряє код одразу, порожня письмова —
 * 0 без ШІ, решта письмових іде в чергу «grade». Повторна здача нічого не міняє.
 */
export async function submitAttempt(db: Db, attemptId: string, now = new Date()) {
  const attempt = await db.attempt.findUniqueOrThrow({ where: { id: attemptId }, include: { answers: true, session: true } });
  if (attempt.status === "submitted" || attempt.status === "graded") return attempt;
  const variant = JSON.parse(attempt.variant) as VariantItem[];
  const questions = new Map((await db.question.findMany({ where: { id: { in: variant.map((v) => v.questionId) } } })).map((q) => [q.id, q]));
  const answers = new Map(attempt.answers.map((a) => [a.questionId, a]));
  let points = 0, max = 0, pending = 0;
  const writes = [];
  for (const item of variant) {
    const q = questions.get(item.questionId);
    if (!q) continue;
    max += q.maxPoints;
    const a = answers.get(q.id);
    if (q.type === "choice") {
      const got = isCorrect(item, a?.position) ? q.maxPoints : 0;
      points += got;
      writes.push(db.answer.upsert({ where: { attemptId_questionId: { attemptId, questionId: q.id } }, create: { attemptId, questionId: q.id, changedAt: now, points: got, gradedBy: "auto" }, update: { points: got, gradedBy: "auto" } }));
    } else if (!a?.text?.trim()) {
      writes.push(db.answer.upsert({ where: { attemptId_questionId: { attemptId, questionId: q.id } }, create: { attemptId, questionId: q.id, changedAt: now, text: "", points: 0, gradedBy: "auto" }, update: { points: 0, gradedBy: "auto" } }));
    } else pending++;
  }
  const graded = pending === 0;
  await db.$transaction([
    ...writes,
    db.attempt.update({
      where: { id: attemptId },
      data: { status: graded ? "graded" : "submitted", submittedAt: now, gradedAt: graded ? now : null, points: graded ? points : null, maxPoints: max, grade12: graded ? toGrade12(points, max, gradeTableOf(attempt.session.gradeTable)) : null },
    }),
  ]);
  if (!graded) await enqueue(db, "grade", { attemptId });
  return db.attempt.findUniqueOrThrow({ where: { id: attemptId } });
}

/** Закриває сесію: недоздані спроби здаються як є. */
export async function closeSession(db: Db, sessionId: string, now = new Date()) {
  const open = await db.attempt.findMany({ where: { sessionId, status: "in_progress" }, select: { id: true } });
  for (const a of open) await submitAttempt(db, a.id, now);
  await db.session.update({ where: { id: sessionId }, data: { status: "closed", closedAt: now } });
}

/** Час тесту вийшов: здаємо недоздані спроби й закриваємо урок. */
export async function closeExpiredSessions(db: Db, now = new Date()): Promise<number> {
  // Після сну чи вимкнення сервер учня спершу зсуває кінець тестів на час простою (серцебиття).
  // Поки серцебиття старе, нічого не закриваємо: інакше закрили б тести, які ще тривають.
  const beat = await db.setting.findUnique({ where: { key: "pupil_heartbeat" } });
  if (!beat || now.getTime() - new Date(beat.value).getTime() > 30_000) return 0;
  const expired = await db.session.findMany({ where: { status: "open", endsAt: { lte: now } }, select: { id: true } });
  for (const s of expired) await closeSession(db, s.id, now);
  return expired.length;
}
