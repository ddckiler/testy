import { expect, test } from "vitest";

import { bankData } from "@/server/bank-data";
import { createSession } from "@/server/sessions";
import { editTeacherWritten } from "@/server/teacher-questions";

import { seedLesson } from "../helpers/lesson";

const input = { type: "written", level: 2, text: "Поясніть алгоритм перевірки.", reference: "Спочатку перевіряють безпеку, потім повідомляють результат.", criteria: [{ text: "Перевірка безпеки", points: 2 }, { text: "Повідомлення результату", points: 1.5 }], slides: [], quote: "" };

test("edit text, reference and all six criteria before a lesson; keep source links and export the new rubric", async () => {
  const l = await seedLesson({ written: 1 });
  try {
    await l.db.session.deleteMany();
    const q = await l.db.question.findFirstOrThrow({ where: { testId: l.test.id, type: "written" } });
    const criteria = Array.from({ length: 6 }, (_, i) => ({ text: `Критерій ${i + 1}`, points: 0.5 }));
    const edited = await editTeacherWritten(l.db, l.teacher.id, q.id, { ...input, criteria });
    expect(edited).toMatchObject({ id: q.id, text: input.text, reference: input.reference, maxPoints: 3, source: q.source, quote: q.quote, slides: q.slides, level: q.level });
    expect(JSON.parse(edited.criteria)).toEqual(criteria);
    expect(edited.editedAt).not.toBeNull();
    const t = await l.db.test.findUniqueOrThrow({ where: { id: l.test.id }, include: { questions: true } });
    expect(bankData(t, "Презентація").questions.find((x) => x.text === input.text)).toMatchObject({ reference: input.reference, criteria });
    await createSession(l.db, { testId: l.test.id, classId: l.klass.id });
    await expect(editTeacherWritten(l.db, l.teacher.id, q.id, input)).rejects.toThrow(/іде урок/);
    expect((await l.db.question.findUniqueOrThrow({ where: { id: q.id } })).criteria).toBe(edited.criteria);
  } finally { await l.db.$disconnect(); }
});

test("reject foreign IDs, choice questions, working tests and invalid rubrics without partial writes", async () => {
  const l = await seedLesson({ written: 1 });
  try {
    await l.db.session.deleteMany();
    const q = await l.db.question.findFirstOrThrow({ where: { testId: l.test.id, type: "written" } });
    const choice = await l.db.question.findFirstOrThrow({ where: { testId: l.test.id, type: "choice" } });
    await expect(editTeacherWritten(l.db, "інший", q.id, input)).rejects.toThrow(/не знайдено/);
    await expect(editTeacherWritten(l.db, l.teacher.id, choice.id, input)).rejects.toThrow(/не знайдено/);
    for (const change of [{ text: " " }, { reference: " " }, { criteria: [] }, { criteria: [{ text: " ", points: 1 }] }, { criteria: [{ text: "Критерій", points: -1 }] }, { criteria: Array.from({ length: 7 }, () => ({ text: "Критерій", points: 1 })) }]) {
      await expect(editTeacherWritten(l.db, l.teacher.id, q.id, { ...input, ...change })).rejects.toThrow(/Заповніть/);
    }
    await l.db.test.update({ where: { id: l.test.id }, data: { status: "generating" } });
    await expect(editTeacherWritten(l.db, l.teacher.id, q.id, input)).rejects.toThrow(/ШІ ще працює/);
    expect(await l.db.question.findUniqueOrThrow({ where: { id: q.id } })).toEqual(q);
  } finally { await l.db.$disconnect(); }
});
