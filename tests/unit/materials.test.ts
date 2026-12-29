import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { expect, test } from "vitest";

import { bankData } from "@/server/bank-data";
import { readStoredFile, storeFile } from "@/server/files";
import { exportMaterials, importMaterials } from "@/server/materials";
import { addTeacherWritten } from "@/server/teacher-questions";

import { freshDb } from "../helpers/db";
import { seedLesson } from "../helpers/lesson";

test("presentation, slides, OCR, settings and AI/teacher questions transfer to another database without pupils or grades", async () => {
  const l = await seedLesson();
  const target = await freshDb();
  const teacher = await target.db.teacher.create({ data: { name: "Інший учитель", passwordHash: "secret" } });
  const from = mkdtempSync(join(tmpdir(), "testy-materials-from-"));
  const to = mkdtempSync(join(tmpdir(), "testy-materials-to-"));
  const source = strToU8("Оригінальний файл презентації.");
  await l.db.presentation.update({ where: { id: l.test.presentationId }, data: { fileHash: storeFile(source, from) } });
  await l.db.slide.create({ data: { presentationId: l.test.presentationId, n: 3, title: "Прихований слайд", text: "Текст", notes: "Нотатки", ocrText: "З картинки", images: 1, included: false } });
  await l.db.session.deleteMany();
  const written = await addTeacherWritten(l.db, l.teacher.id, l.test.id, { type: "written", level: 2, text: "Поясніть правило.", reference: "Зразкова відповідь.", criteria: [{ text: "Вказане правило", points: 2 }], slides: [3], quote: "Текст" });
  const bank = bankData(await l.db.test.findUniqueOrThrow({ where: { id: l.test.id }, include: { questions: true } }), "Фотосинтез");
  expect(bank.questions.find((q) => q.text === written.text)?.source).toBe("teacher");
  const data = await exportMaterials(l.db, l.teacher.id, l.test.presentationId, from);
  const json = strFromU8(unzipSync(data)["materials.json"]);
  expect(json).not.toMatch(/pinHash|passwordHash|teacherId|sessionId|pupilId|Іваненко|Петренко/);
  const p = await importMaterials(target.db, teacher.id, data, to);
  expect(p.id).not.toBe(l.test.presentationId);
  expect(p.teacherId).toBe(teacher.id);
  expect(readStoredFile(p.fileHash, to)).toEqual(source);
  expect(await target.db.slide.findMany({ where: { presentationId: p.id } })).toMatchObject([{ n: 3, included: false, notes: "Нотатки", ocrText: "З картинки", images: 1 }]);
  const tests = await target.db.test.findMany({ where: { presentationId: p.id }, include: { questions: true } });
  expect(tests).toHaveLength(1);
  expect(tests[0]).toMatchObject({ status: "ready", choicePerPupil: 5, writtenPerPupil: 1 });
  expect(tests[0].questions).toHaveLength(18);
  expect(tests[0].questions.find((q) => q.text === written.text)).toMatchObject({ source: "teacher", maxPoints: 2, reference: written.reference, criteria: written.criteria });
  expect(await target.db.pupil.count()).toBe(0);
  expect(await target.db.session.count()).toBe(0);
  expect(await target.db.job.count()).toBe(0);
  // Повторний імпорт створює копію, не перезаписує матеріали на комп’ютері.
  await importMaterials(target.db, teacher.id, data, to);
  expect(await target.db.presentation.count()).toBe(2);
  await l.db.$disconnect();
  await target.db.$disconnect();
});

test("malformed, foreign, oversized and duplicate-slide archives leave the database unchanged; export checks ownership and busy state", async () => {
  const l = await seedLesson();
  await l.db.presentation.update({ where: { id: l.test.presentationId }, data: { fileHash: "" } });
  const good = await exportMaterials(l.db, l.teacher.id, l.test.presentationId);
  const files = unzipSync(good);
  const manifest = JSON.parse(strFromU8(files["materials.json"]));
  const bad = [strToU8("не комплект"), zipSync({ "other.json": strToU8("{}") }), zipSync({ "materials.json": new Uint8Array(6 * 1024 * 1024) }), zipSync({ "materials.json": strToU8(JSON.stringify({ ...manifest, version: 99 })) })];
  const slide = { n: 1, title: "", text: "", notes: "", ocrText: "", images: 0, included: true };
  bad.push(zipSync({ "materials.json": strToU8(JSON.stringify({ ...manifest, slides: [slide, slide] })) }));
  for (const data of bad) await expect(importMaterials(l.db, l.teacher.id, data)).rejects.toThrow(/Комплект/);
  expect(await l.db.presentation.count()).toBe(1);
  await expect(exportMaterials(l.db, "інший-учитель", l.test.presentationId)).rejects.toThrow(/не знайдено/);
  await l.db.test.update({ where: { id: l.test.id }, data: { status: "generating" } });
  await expect(exportMaterials(l.db, l.teacher.id, l.test.presentationId)).rejects.toThrow(/Дочекайтеся/);
  await l.db.$disconnect();
});

test("manual written questions require an owned, ready, unused test and valid grading criteria", async () => {
  const l = await seedLesson();
  const q = { type: "written", level: 2, text: "Поясніть правило.", reference: "Зразок.", criteria: [{ text: "Правило", points: 1 }], slides: [], quote: "" };
  await expect(addTeacherWritten(l.db, l.teacher.id, l.test.id, q)).rejects.toThrow(/Скопіюйте/);
  await l.db.session.deleteMany();
  await expect(addTeacherWritten(l.db, "чужий", l.test.id, q)).rejects.toThrow(/не знайдено/);
  await expect(addTeacherWritten(l.db, l.teacher.id, l.test.id, { ...q, reference: " " })).rejects.toThrow(/Заповніть/);
  await expect(addTeacherWritten(l.db, l.teacher.id, l.test.id, { ...q, criteria: [{ text: "Правило", points: -1 }] })).rejects.toThrow(/Заповніть/);
  expect(await l.db.question.count()).toBe(17);
  await l.db.$disconnect();
});

test("a presentation can transfer before any questions have been created", async () => {
  const l = await seedLesson();
  await l.db.test.deleteMany();
  await l.db.presentation.update({ where: { id: l.test.presentationId }, data: { fileHash: "" } });
  await l.db.slide.create({ data: { presentationId: l.test.presentationId, n: 1, title: "Тема", text: "Матеріал для майбутніх питань." } });
  const data = await exportMaterials(l.db, l.teacher.id, l.test.presentationId);
  const p = await importMaterials(l.db, l.teacher.id, data);
  expect(await l.db.slide.count({ where: { presentationId: p.id } })).toBe(1);
  expect(await l.db.test.count({ where: { presentationId: p.id } })).toBe(0);
  await l.db.$disconnect();
});
