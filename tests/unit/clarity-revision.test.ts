import { expect, test } from "vitest";

import { lacksContext } from "@/lib/questions/clarity";
import { validateChoice, validateWritten, FAIL } from "@/lib/questions/validate";
import { editBankQuestion } from "@/server/teacher-questions";
import { createSession } from "@/server/sessions";
import { seedLesson } from "../helpers/lesson";

test("flag missing context in choice and written stems, accept questions which supply the description", () => {
  const common = { question: "Який це матеріал з даними характеристиками?", quote: "Чистий кварц є прозорим мінералом.", level: 1 as const, slides: [1] };
  const slides = [{ n: 1, text: common.quote }];
  expect(validateChoice({ ...common, answer: "Кварц", distractors: ["Гіпс", "Мідь", "Золото"], explanation: "" }, slides, []).fails).toContain(FAIL.unclear);
  expect(validateWritten({ ...common, reference_answer: "Кварц", criteria: [] }, slides, []).fails).toContain(FAIL.unclear);
  for (const text of ["Що це таке?", "Як він працює?", "Що відбувається у цьому випадку?"]) expect(lacksContext(text)).toBe(true);
  for (const text of ["Як працює термометр?", "Яка це фігура з такими ознаками: три сторони та три кути?", "Вода охолола до нуля. Що відбувається у цьому випадку?"]) expect(lacksContext(text)).toBe(false);
});

test("revised choice key is used in the next lesson while previous answers and grades keep the old question", async () => {
  const l = await seedLesson();
  try {
    const db = l.db;
    const attempt = await db.attempt.findFirstOrThrow({ where: { sessionId: l.session.id } });
    const item = JSON.parse(attempt.variant)[0];
    const q = await db.question.findUniqueOrThrow({ where: { id: item.questionId } });
    await db.answer.create({ data: { attemptId: attempt.id, questionId: q.id, points: 1, position: item.order.indexOf(0), changedAt: new Date() } });
    await db.session.update({ where: { id: l.session.id }, data: { status: "closed" } });
    const patch = { text: "Як називається столиця України?", answer: "Київ", distractors: '["Львів","Суми","Одеса"]', explanation: "" };
    const revised = await editBankQuestion(db, l.teacher.id, q.id, patch);
    expect(revised).toMatchObject({ testId: q.testId, status: "active", answer: "Київ" });
    await expect(editBankQuestion(db, l.teacher.id, q.id, patch)).rejects.toThrow();
    const previous = await db.answer.findFirstOrThrow({ where: { attemptId: attempt.id }, include: { question: true } });
    expect(previous).toMatchObject({ points: 1, question: { id: q.id, text: q.text, answer: q.answer } });
    await db.question.updateMany({ where: { testId: q.testId, status: "active", id: { not: revised.id } }, data: { status: "removed" } });
    const lesson = await createSession(db, { testId: q.testId, classId: l.klass.id });
    const next = await db.attempt.findFirstOrThrow({ where: { sessionId: lesson.id } });
    expect(JSON.parse(next.variant).map((v: { questionId: string }) => v.questionId)).toEqual([revised.id]);
  } finally { await l.db.$disconnect(); }
});
