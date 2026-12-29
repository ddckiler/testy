import { strToU8 } from "fflate";
import { expect, test } from "vitest";

import { bankData } from "@/server/bank-data";
import { importHash, prepareBank, previewImport } from "@/server/import-preview";
import { exportMaterials, parseMaterials } from "@/server/materials";

import { seedLesson } from "../helpers/lesson";

test("preview counts types and duplicate occurrences without writing; local duplicates belong to this teacher only", async () => {
  const l = await seedLesson();
  try {
    const t = await l.db.test.findUniqueOrThrow({ where: { id: l.test.id }, include: { questions: true } });
    const bank = bankData(t, "Матеріал");
    const original = bank.questions[0];
    bank.questions = [original, { ...original, text: original.text.toUpperCase() + "!!!" }, { type: "written", level: 1, text: "Нове унікальне письмове", reference: "Зразок", criteria: [{ text: "Пояснення", points: 1 }], slides: [], quote: "" }];
    const bytes = strToU8(JSON.stringify(bank));
    const counts = [await l.db.presentation.count(), await l.db.test.count(), await l.db.question.count()];
    const preview = await previewImport(l.db, l.teacher.id, bytes, bank.test.title, [bank]);
    expect(preview).toMatchObject({ choice: 2, written: 1, duplicatesInFile: 1, duplicatesHere: 2, hash: importHash(bytes) });
    expect((await previewImport(l.db, "another-teacher", bytes, "Назва", [bank])).duplicatesHere).toBe(0);
    expect([await l.db.presentation.count(), await l.db.test.count(), await l.db.question.count()]).toEqual(counts);
  } finally { await l.db.$disconnect(); }
});

test("bank preview reports excluded invalid choices and matches the final prepared count", async () => {
  const l = await seedLesson();
  try {
    const bank = bankData(await l.db.test.findUniqueOrThrow({ where: { id: l.test.id }, include: { questions: true } }), "Матеріал");
    const q = bank.questions.find((q) => q.type === "choice")!;
    bank.questions = [q, { ...q, distractors: [q.answer, "Б", "В"] }];
    expect(prepareBank(JSON.stringify(bank))).toMatchObject({ excluded: 1, bank: { questions: [q] } });
    expect(() => prepareBank("не JSON")).toThrow(/JSON/);
    expect(() => prepareBank(JSON.stringify({ ...bank, questions: [bank.questions[1]] }))).toThrow(/придатного/);
  } finally { await l.db.$disconnect(); }
});

test("materials preview shares archive validation and creates no presentations", async () => {
  const l = await seedLesson();
  try {
    await l.db.presentation.update({ where: { id: l.test.presentationId }, data: { fileHash: "" } });
    await l.db.slide.create({ data: { presentationId: l.test.presentationId, n: 1, title: "Тема", text: "Слайд" } });
    const data = await exportMaterials(l.db, l.teacher.id, l.test.presentationId);
    const { manifest } = parseMaterials(data);
    const preview = await previewImport(l.db, l.teacher.id, data, manifest.presentation.title, manifest.banks, manifest.slides.length);
    expect(preview).toMatchObject({ slides: 1, banks: 1, choice: 17, written: 0, duplicatesHere: 17 });
    expect(await l.db.presentation.count()).toBe(1);
    expect(() => parseMaterials(strToU8("пошкоджено"))).toThrow(/пошкоджений/);
  } finally { await l.db.$disconnect(); }
});
