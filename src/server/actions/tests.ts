"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { Difficulty } from "@/lib/questions/levels";
import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";
import { getSigningKey } from "@/server/keys";
import { overrideAnswer } from "@/server/grading";
import { enqueue } from "@/server/jobs";
import { deleteSession, deleteTest, sessionDeletionBlock, testDeletionBlock } from "@/server/removal";
import { allowPendingDevice, closeSession, createSession, releaseAttempt, startSessionForAll } from "@/server/sessions";

export type TestState = { error?: string } | null;

const DIFFICULTIES: Difficulty[] = ["easy", "medium", "hard"];

/** Новий тест з презентації: складність і кількість питань на учня, банк складає worker. */
export async function createTest(_: TestState, form: FormData): Promise<TestState> {
  const teacher = await requireTeacher();
  const db = await getDb();
  const p = await db.presentation.findFirst({ where: { id: String(form.get("presentationId")), teacherId: teacher.id }, include: { slides: { where: { included: true }, select: { id: true } } } });
  if (!p) return { error: "Презентацію не знайдено." };
  if (p.status !== "ready") return { error: "Презентація ще не прочитана." };
  if (!p.slides.length) return { error: "Позначте хоча б один слайд для тесту." };
  const difficulty = String(form.get("difficulty")) as Difficulty;
  if (!DIFFICULTIES.includes(difficulty)) return { error: "Виберіть складність." };
  const choicePerPupil = Number(form.get("choicePerPupil"));
  if (!Number.isInteger(choicePerPupil) || choicePerPupil < 3 || choicePerPupil > 40) return { error: "Питань на учня — від 3 до 40." };
  const writtenPerPupil = Number(form.get("writtenPerPupil") ?? 0);
  if (!Number.isInteger(writtenPerPupil) || writtenPerPupil < 0 || writtenPerPupil > 40) return { error: "Письмових питань — від 0 до 40." };
  const rawLimit = String(form.get("timeLimitMin") ?? "").trim();
  const timeLimitMin = rawLimit ? Number(rawLimit) : null;
  if (timeLimitMin !== null && (!Number.isInteger(timeLimitMin) || timeLimitMin < 5 || timeLimitMin > 180)) return { error: "Час на тест — від 5 до 180 хвилин або порожньо." };
  const title = String(form.get("title") ?? "").trim().slice(0, 120) || p.title;
  // «Скласти самому»: банк одразу готовий і порожній — питання вчитель додає сам, ШІ не складає.
  const manual = form.get("mode") === "manual";
  const test = await db.test.create({ data: { teacherId: teacher.id, presentationId: p.id, title, difficulty, choicePerPupil, writtenPerPupil, timeLimitMin, ...(manual && { status: "ready" }) } });
  if (!manual) await enqueue(db, "generate", { testId: test.id, slideIds: p.slides.map((s) => s.id) });
  redirect(`/tests/${test.id}`);
}

/** Перейменувати створений тест. */
export async function renameTest(form: FormData): Promise<void> {
  const teacher = await requireTeacher();
  const testId = String(form.get("testId"));
  const title = String(form.get("title") ?? "").trim().slice(0, 120);
  if (!title) return;
  await (await getDb()).test.updateMany({ where: { id: testId, teacherId: teacher.id }, data: { title } });
  revalidatePath(`/tests/${testId}`);
  revalidatePath("/tests");
}

export async function startSession(_: TestState, form: FormData): Promise<TestState> {
  const teacher = await requireTeacher();
  const db = await getDb();
  const test = await db.test.findFirst({ where: { id: String(form.get("testId")), teacherId: teacher.id }, include: { _count: { select: { questions: { where: { status: "active" } } } } } });
  if (!test || test.status !== "ready" || !test._count.questions) return { error: "Тест ще не готовий." };
  const showGrade = form.get("showGrade") === "after_review" ? "after_review" : "immediately";
  const showAnswers = form.get("showAnswers") === "after_close" ? "after_close" : "immediately";
  const joinMode = form.get("joinMode") === "pin" ? "pin" : "list";
  // Новий клас — лише назва: список учнів не обов'язковий, учні впишуть себе самі.
  const classId = String(form.get("classId") ?? "");
  const newName = String(form.get("newClass") ?? "").trim().slice(0, 40);
  if ((!classId || classId === "new") && !newName) return { error: "Впишіть назву класу, наприклад 7-Б." };
  const klass =
    !classId || classId === "new"
      ? { ...(await db.class.create({ data: { teacherId: teacher.id, name: newName } })), _count: { pupils: 0 } }
      : await db.class.findFirst({ where: { id: classId, teacherId: teacher.id }, include: { _count: { select: { pupils: { where: { removedAt: null } } } } } });
  if (!klass) return { error: "Виберіть клас." };
  if (joinMode === "pin" && !klass._count.pupils) return { error: "Для входу з PIN потрібен список учнів у «Класах». Без списку — вхід за іменем: учні впишуть себе самі." };
  const session = await createSession(db, { testId: test.id, classId: klass.id, showGrade, showAnswers, joinMode });
  // Меню («Іде урок») — у спільному макеті: оновлюємо й його.
  revalidatePath("/", "layout");
  redirect(`/sessions/${session.id}`);
}

/** «Почати тест для всіх»: однаковий відлік на проєкторі й телефонах. */
export async function startForAll(form: FormData): Promise<void> {
  const teacher = await requireTeacher();
  const db = await getDb();
  const session = await db.session.findFirst({ where: { id: String(form.get("sessionId")), test: { teacherId: teacher.id } } });
  if (!session || session.status !== "open") return;
  await startSessionForAll(db, session.id);
  revalidatePath(`/sessions/${session.id}`);
}

export async function endSession(form: FormData): Promise<void> {
  const teacher = await requireTeacher();
  const db = await getDb();
  const session = await db.session.findFirst({ where: { id: String(form.get("sessionId")), test: { teacherId: teacher.id } } });
  if (!session || session.status !== "open") return;
  await closeSession(db, session.id);
  revalidatePath("/", "layout");
  redirect(`/sessions/${session.id}`);
}

/** Учень перейшов на інший телефон: дозволяємо новий пристрій, старий більше не діє. */
export async function approveDevice(form: FormData): Promise<void> {
  const teacher = await requireTeacher();
  const db = await getDb();
  const a = await db.attempt.findFirst({ where: { id: String(form.get("attemptId")), session: { test: { teacherId: teacher.id } } } });
  if (!a?.pendingDeviceId) return;
  await allowPendingDevice(db, await getSigningKey(db), a.id, String(form.get("device") ?? ""));
  revalidatePath(`/sessions/${a.sessionId}`);
}

/** «Викинути» з радара: хтось натиснув чуже ім'я — телефон повертається до списку, ім'я знову вільне. */
export async function releasePupil(form: FormData): Promise<void> {
  const teacher = await requireTeacher();
  const db = await getDb();
  const a = await db.attempt.findFirst({ where: { id: String(form.get("attemptId")), session: { status: "open", test: { teacherId: teacher.id } } } });
  if (!a) return;
  await releaseAttempt(db, a.id);
  revalidatePath(`/sessions/${a.sessionId}`);
}

export async function setAnswerPoints(form: FormData): Promise<void> {
  const teacher = await requireTeacher();
  const db = await getDb();
  const ans = await db.answer.findFirst({ where: { id: String(form.get("answerId")), attempt: { session: { test: { teacherId: teacher.id } } } }, include: { attempt: true } });
  const raw = String(form.get("points") ?? "").trim().replace(",", ".");
  const points = Number(raw);
  if (!ans || raw === "" || !Number.isFinite(points)) return;
  await overrideAnswer(db, { answerId: ans.id, points });
  revalidatePath(`/sessions/${ans.attempt.sessionId}`);
  revalidatePath(`/sessions/${ans.attempt.sessionId}/attempts/${ans.attemptId}`);
}

/** Видалити тест разом з питаннями й уроками з нього. */
export async function removeTest(_: TestState, form: FormData): Promise<TestState> {
  const teacher = await requireTeacher();
  const db = await getDb();
  const test = await db.test.findFirst({ where: { id: String(form.get("testId")), teacherId: teacher.id } });
  if (!test) return { error: "Тест не знайдено." };
  const block = await testDeletionBlock(db, test.id);
  if (block) return { error: block };
  await deleteTest(db, test.id);
  revalidatePath("/tests");
  redirect("/tests");
}

/** Видалити урок разом з роботами учнів і оцінками. */
export async function removeSession(_: TestState, form: FormData): Promise<TestState> {
  const teacher = await requireTeacher();
  const db = await getDb();
  const session = await db.session.findFirst({ where: { id: String(form.get("sessionId")), test: { teacherId: teacher.id } } });
  if (!session) return { error: "Урок не знайдено." };
  const block = await sessionDeletionBlock(db, session.id);
  if (block) return { error: block };
  await deleteSession(db, session.id);
  revalidatePath("/");
  redirect(`/tests/${session.testId}`);
}
