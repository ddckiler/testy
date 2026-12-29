import { bankFileSchema } from "@/lib/questions/bank-file";

import type { Db } from "./db";
import { copyQuestion } from "./combine-tests";
import { questionData } from "./bank-data";

function writtenInput(input: unknown) {
  const result = bankFileSchema.shape.questions.element.safeParse(input);
  if (!result.success || result.data.type !== "written" || !result.data.text.trim() || !result.data.reference.trim() || result.data.criteria.some((c) => !c.text.trim())) throw new Error("Заповніть питання, зразкову відповідь і критерії (від 0,5 до 5 балів за критерій).");
  return result.data;
}

/** Додане вчителем письмове питання стає частиною готового банку. */
export async function addTeacherWritten(db: Db, teacherId: string, testId: string, input: unknown) {
  const q = writtenInput(input);
  return db.$transaction(async (tx) => {
    const test = await tx.test.findFirst({ where: { id: testId, teacherId }, include: { _count: { select: { sessions: true } } } });
    if (!test) throw new Error("Тест не знайдено.");
    if (test._count.sessions || test.status !== "ready") throw new Error("Питання можна додати до готового тесту без проведених уроків. Скопіюйте тест і правте копію.");
    const question = await tx.question.create({ data: { testId, ...questionData(q), source: "teacher" } });
    if (!test.writtenPerPupil) await tx.test.update({ where: { id: testId }, data: { writtenPerPupil: 1 } });
    return question;
  });
}

type ChoiceEdit = { text: string; answer: string; distractors: string; explanation: string };
type WrittenEdit = { text: string; reference: string; criteria: string; maxPoints: number };

/** Старий ID залишається у виданих варіантах, відповідях і оцінках. */
export async function editBankQuestion(db: Db, teacherId: string, questionId: string, change: ChoiceEdit | WrittenEdit) {
  return db.$transaction(async (tx) => {
    const q = await tx.question.findFirst({
      where: { id: questionId, test: { teacherId }, type: "answer" in change ? "choice" : "written", status: "active" },
      include: { test: { select: { status: true, _count: { select: { sessions: true } } } } },
    });
    if (!q) throw new Error("Питання не знайдено або його вже змінено. Оновіть сторінку.");
    if (q.test.status !== "ready") throw new Error("ШІ ще працює — дочекайтеся завершення.");
    const editedAt = new Date();
    if (!q.test._count.sessions) return tx.question.update({ where: { id: q.id }, data: { ...change, editedAt } });
    if (await tx.session.count({ where: { testId: q.testId, status: "open" } })) throw new Error("Зараз іде урок. Завершіть його або редагуйте питання в копії.");
    await tx.question.update({ where: { id: q.id }, data: { status: "superseded" } });
    return tx.question.create({ data: { ...copyQuestion(q), ...change, testId: q.testId, createdAt: q.createdAt, editedAt } });
  });
}

export async function editTeacherWritten(db: Db, teacherId: string, questionId: string, input: unknown) {
  const next = writtenInput(input);
  return editBankQuestion(db, teacherId, questionId, {
    text: next.text, reference: next.reference, criteria: JSON.stringify(next.criteria),
    maxPoints: next.criteria.reduce((sum, c) => sum + c.points, 0),
  });
}
