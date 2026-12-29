"use server";

import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { combineTests, copyQuestion } from "@/server/combine-tests";
import { redirect } from "next/navigation";

import { hasRussianLetters, normalizeForMatch } from "@/lib/text/normalize";
import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";
import { importHash, prepareBank, previewImport, type ImportState } from "@/server/import-preview";
import { questionData } from "@/server/bank-data";
import { addTeacherWritten, editBankQuestion, editTeacherWritten } from "@/server/teacher-questions";

export type QuestionState = { error?: string; ok?: string; values?: Record<string, string> } | null;

async function ownQuestion(id: string) {
  const teacher = await requireTeacher();
  const db = await getDb();
  const q = await db.question.findFirst({ where: { id, test: { teacherId: teacher.id } }, include: { test: { include: { _count: { select: { sessions: true } } } } } });
  return { db, q };
}

/** Прибране питання не потрапить у нові уроки; у вже проведених лишається, як було. */
export async function setQuestionStatus(form: FormData): Promise<void> {
  const { db, q } = await ownQuestion(String(form.get("questionId")));
  if (!q) return;
  await db.question.updateMany({ where: { id: q.id, status: { in: ["removed", "active"] } }, data: { status: form.get("status") === "active" ? "active" : "removed" } });
  revalidatePath(`/tests/${q.testId}`);
}

function checkChoice(text: string, answer: string, distractors: string[]): string | null {
  if (!text || !answer || distractors.some((d) => !d)) return "Заповніть питання, правильну і три неправильні відповіді.";
  if (new Set([answer, ...distractors].map(normalizeForMatch)).size !== 4) return "Варіанти відповіді мають бути різні.";
  if ([text, answer, ...distractors].some(hasRussianLetters)) return "У тексті є літери ы, э, ъ чи ё.";
  return null;
}

const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

export async function updateChoice(_: QuestionState, form: FormData): Promise<QuestionState> {
  const teacher = await requireTeacher();
  const text = field(form, "text"), answer = field(form, "answer");
  const distractors = [field(form, "d1"), field(form, "d2"), field(form, "d3")];
  const error = checkChoice(text, answer, distractors);
  if (error) return { error };
  try {
    const q = await editBankQuestion(await getDb(), teacher.id, field(form, "questionId"), { text, answer, distractors: JSON.stringify(distractors), explanation: field(form, "explanation") });
    revalidatePath(`/tests/${q.testId}`);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Не вдалося зберегти питання." };
  }
  return { ok: "Збережено." };
}

export async function addChoice(_: QuestionState, form: FormData): Promise<QuestionState> {
  const teacher = await requireTeacher();
  const db = await getDb();
  const test = await db.test.findFirst({ where: { id: field(form, "testId"), teacherId: teacher.id } });
  if (!test) return { error: "Тест не знайдено." };
  const text = field(form, "text"), answer = field(form, "answer");
  const distractors = [field(form, "d1"), field(form, "d2"), field(form, "d3")];
  const error = checkChoice(text, answer, distractors);
  if (error) return { error };
  const level = Math.min(3, Math.max(1, Number(form.get("level")) || 1));
  await db.question.create({ data: { testId: test.id, type: "choice", level, text, answer, distractors: JSON.stringify(distractors), explanation: field(form, "explanation"), source: "teacher", maxPoints: 1 } });
  revalidatePath(`/tests/${test.id}`);
  return { ok: "Додано." };
}

export async function addWritten(_: QuestionState, form: FormData): Promise<QuestionState> {
  const teacher = await requireTeacher();
  const testId = field(form, "testId");
  const criteria = [1, 2, 3].filter((i) => field(form, `criterion${i}`)).map((i) => ({ text: field(form, `criterion${i}`), points: Number(form.get(`points${i}`)) }));
  try {
    await addTeacherWritten(await getDb(), teacher.id, testId, { type: "written", text: field(form, "text"), reference: field(form, "reference"), level: Number(form.get("level")), criteria, slides: [], quote: "" });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Не вдалося додати питання." };
  }
  revalidatePath(`/tests/${testId}`);
  return { ok: "Письмове питання додано. У нових варіантах буде щонайменше одне письмове питання." };
}

export async function updateWritten(_: QuestionState, form: FormData): Promise<QuestionState> {
  const teacher = await requireTeacher();
  const questionId = field(form, "questionId");
  const criteria = [1, 2, 3, 4, 5, 6].filter((i) => field(form, `criterion${i}`)).map((i) => ({ text: field(form, `criterion${i}`), points: Number(form.get(`points${i}`)) }));
  try {
    const q = await editTeacherWritten(await getDb(), teacher.id, questionId, { type: "written", text: field(form, "text"), reference: field(form, "reference"), level: Number(form.get("level")), criteria, slides: [], quote: "" });
    revalidatePath(`/tests/${q.testId}`);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Не вдалося зберегти питання." };
  }
  return { ok: "Збережено питання, зразок і критерії оцінювання." };
}

/** Копія тесту з усіма активними питаннями — щоб правити після проведеного уроку. */
export async function copyTest(form: FormData): Promise<void> {
  const teacher = await requireTeacher();
  const db = await getDb();
  const t = await db.test.findFirst({ where: { id: field(form, "testId"), teacherId: teacher.id }, include: { questions: { where: { status: "active" } } } });
  if (!t) return;
  const focus = field(form, "questionId");
  const target = t.questions.some((q) => q.id === focus) ? randomUUID() : undefined;
  const copy = await db.test.create({
    data: { teacherId: teacher.id, presentationId: t.presentationId, title: `${t.title} (копія)`.slice(0, 120), difficulty: t.difficulty, choicePerPupil: t.choicePerPupil, writtenPerPupil: t.writtenPerPupil, timeLimitMin: t.timeLimitMin, status: "ready", progressDone: t.questions.length, progressTotal: t.questions.length,
      questions: { create: t.questions.map((q) => ({ ...copyQuestion(q), ...(q.id === focus && { id: target }) })) },
    },
  });
  redirect(`/tests/${copy.id}${target ? `?edit=${target}#question-${target}` : ""}`);
}

/** Банк з файлу: тест одразу готовий, презентації на цьому комп'ютері не потрібно. */
export async function importBank(_: ImportState, form: FormData): Promise<ImportState> {
  const teacher = await requireTeacher();
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Виберіть файл банку (.json)." };
  if (file.size > 5 * 1024 * 1024) return { error: "Завеликий файл для банку питань." };
  const data = new Uint8Array(await file.arrayBuffer());
  const db = await getDb();
  let prepared: ReturnType<typeof prepareBank>;
  try { prepared = prepareBank(new TextDecoder().decode(data)); }
  catch (err) { return { error: err instanceof Error ? err.message : "Не вдалося прочитати банк." }; }
  const { bank, excluded } = prepared;
  if (form.get("intent") !== "confirm" || form.get("hash") !== importHash(data)) {
    return { preview: await previewImport(db, teacher.id, data, bank.test.title, [bank], undefined, excluded) };
  }
  const test = await db.$transaction(async (tx) => {
    const p = await tx.presentation.create({ data: { teacherId: teacher.id, title: bank.presentation.title || bank.test.title, fileName: file.name.slice(0, 200), fileHash: "", format: "import", status: "ready" } });
    return tx.test.create({ data: { teacherId: teacher.id, presentationId: p.id, ...bank.test, status: "ready", progressDone: bank.questions.length, progressTotal: bank.questions.length, questions: { create: bank.questions.map(questionData) } } });
  });
  redirect(`/tests/${test.id}`);
}

export async function combineForLesson(_: QuestionState, form: FormData): Promise<QuestionState> {
  const teacher = await requireTeacher();
  let id: string;
  try {
    const test = await combineTests(await getDb(), teacher.id, form.getAll("testId").map(String), field(form, "title"));
    id = test.id;
  } catch (error) {
    return { error: error instanceof Error && !error.message.includes("Prisma") ? error.message : "Не вдалося об’єднати тести." };
  }
  redirect(`/tests/${id}`);
}
