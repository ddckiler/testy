import { randomBytes } from "node:crypto";

import { hashSecret } from "@/lib/auth/password";
import type { Db } from "@/server/db";
import { createSession, startSessionForAll } from "@/server/sessions";

import { freshDb } from "./db";

/**
 * Урок для тестів: клас із 4 учнів (двоє — «Іваненко Олег»), тест на 5 питань з банку 17, відкрита сесія.
 * Тест уже запущено для всіх хвилину тому; `lobby` — ще йде збір.
 */
export async function seedLesson(opts: { written?: number; lobby?: boolean; timeLimitMin?: number; joinMode?: "list" | "pin" } = {}) {
  const { db } = await freshDb();
  const teacher = await db.teacher.create({ data: { name: "Вчитель", passwordHash: "x" } });
  const klass = await db.class.create({ data: { teacherId: teacher.id, name: "7-Б" } });
  const names = ["Іваненко Олег", "Петренко Марія", "Іваненко Олег", "Шевчук Ганна"];
  const pins = ["4821", "5930", "6142", "7253"];
  const pupils = [];
  for (const [i, fullName] of names.entries()) pupils.push(await db.pupil.create({ data: { classId: klass.id, fullName, pinHash: await hashSecret(pins[i]), position: i + 1 } }));
  const p = await db.presentation.create({ data: { teacherId: teacher.id, title: "Фотосинтез", fileName: "f.pptx", fileHash: "0".repeat(64), format: "pptx", status: "ready" } });
  const test = await db.test.create({ data: { teacherId: teacher.id, presentationId: p.id, title: "Фотосинтез — перевірка", difficulty: "medium", choicePerPupil: 5, writtenPerPupil: opts.written ?? 0, timeLimitMin: opts.timeLimitMin ?? null, status: "ready" } });
  const levels = [1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3];
  await db.question.createMany({ data: levels.map((level, i) => ({ testId: test.id, type: "choice", level, text: `Питання ${1001 + i}?`, answer: `Правильна ${i + 1}`, distractors: JSON.stringify([`Хибна ${i + 1}а`, `Хибна ${i + 1}б`, `Хибна ${i + 1}в`]), maxPoints: 1 })) });
  if (opts.written) await db.question.createMany({ data: Array.from({ length: 2 * opts.written }, (_, i) => ({ testId: test.id, type: "written", level: 2, text: `Поясни ${2001 + i} ${3001 + i}.`, reference: "Зразок", criteria: JSON.stringify([{ text: "Факт", points: 1 }, { text: "Ще факт", points: 1 }]), maxPoints: 2 })) });
  // За замовчуванням — урок з PIN: на ньому написані старі перевірки входу.
  let session = await createSession(db, { testId: test.id, classId: klass.id, joinMode: opts.joinMode ?? "pin" });
  if (!opts.lobby) session = await startSessionForAll(db, session.id, new Date(Date.now() - 60_000));
  return { db: db as Db, teacher, klass, pupils, pins, test, session, key: randomBytes(32) };
}
