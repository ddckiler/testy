import { strToU8, zipSync } from "fflate";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import { storeFile } from "@/server/files";
import { claimNext, enqueue, finish, requeueStale } from "@/server/jobs";
import { handleGenerate } from "@/worker/handlers/generate";
import { handleParse } from "@/worker/handlers/parse";

import { freshDb } from "../helpers/db";
import { answerTexts, fakeLlm, goodChoice } from "../helpers/fake-llm";

async function seed() {
  const { db } = await freshDb();
  const teacher = await db.teacher.create({ data: { name: "Вчитель", passwordHash: "x" } });
  return { db, teacher };
}

describe("jobs", () => {
  test("grade jobs go before generate, older first", async () => {
    const { db } = await seed();
    await enqueue(db, "generate", { n: 1 });
    await enqueue(db, "grade", { n: 2 });
    await enqueue(db, "grade", { n: 3 });
    expect(JSON.parse((await claimNext(db))!.payload)).toEqual({ n: 2 });
    expect(JSON.parse((await claimNext(db))!.payload)).toEqual({ n: 3 });
    expect(JSON.parse((await claimNext(db))!.payload)).toEqual({ n: 1 });
    expect(await claimNext(db)).toBeNull();
  });

  test("claimed job is not claimed twice; finish records error", async () => {
    const { db } = await seed();
    const id = await enqueue(db, "parse", {});
    const [a, b] = await Promise.all([claimNext(db), claimNext(db)]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    await finish(db, id, "зламалось");
    expect(await db.job.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "failed", error: "зламалось" });
  });

  test("stale running job is requeued on start", async () => {
    const { db } = await seed();
    await enqueue(db, "parse", {});
    const job = await claimNext(db, new Date(Date.now() - 60 * 60_000));
    expect(job).not.toBeNull();
    expect(await requeueStale(db)).toBe(1);
    expect((await claimNext(db))?.id).toBe(job!.id);
  });
});

describe("handlers", () => {
  test("parse handler stores slides in order and excludes hidden", async () => {
    const { db, teacher } = await seed();
    const dir = mkdtempSync(join(tmpdir(), "files-"));
    const hash = storeFile(new Uint8Array(readFileSync(join(import.meta.dirname, "../fixtures/decks/fotosyntez.pptx"))), dir);
    const p = await db.presentation.create({ data: { teacherId: teacher.id, title: "Фотосинтез", fileName: "fotosyntez.pptx", fileHash: hash, format: "pptx" } });
    await handleParse(db, { presentationId: p.id }, dir);
    const slides = await db.slide.findMany({ where: { presentationId: p.id }, orderBy: { n: "asc" } });
    expect(slides).toHaveLength(17);
    expect(slides[2].title).toBe("Умови фотосинтезу");
    expect(slides.filter((s) => !s.included).map((s) => s.n)).toEqual([17]);
    expect((await db.presentation.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("ready");
  });

  test("parse handler marks unsupported file with a readable error", async () => {
    const { db, teacher } = await seed();
    const dir = mkdtempSync(join(tmpdir(), "files-"));
    const hash = storeFile(zipSync({ "xl/workbook.xml": strToU8("<workbook/>") }), dir);
    const p = await db.presentation.create({ data: { teacherId: teacher.id, title: "Х", fileName: "x.xlsx", fileHash: hash, format: "pptx" } });
    await handleParse(db, { presentationId: p.id }, dir);
    expect(await db.presentation.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ status: "failed", error: expect.stringMatching(/^Формат «Excel» не підходить\. Підходять PowerPoint/) });
  });

  test("generate handler saves accepted questions and shortfall", async () => {
    const { db, teacher } = await seed();
    const p = await db.presentation.create({ data: { teacherId: teacher.id, title: "Тема", fileName: "a.pptx", fileHash: "0".repeat(64), format: "pptx", status: "ready" } });
    const text = (n: number) => `Заголовок ${n}. Перше речення слайда номер ${n} про важливе явище. Друге речення слайда номер ${n} про подію. Третє речення слайда ${n}.`;
    await db.slide.createMany({ data: Array.from({ length: 8 }, (_, i) => ({ presentationId: p.id, n: i + 1, title: `С${i + 1}`, text: text(i + 1), included: i !== 7 })) });
    const t = await db.test.create({ data: { teacherId: teacher.id, presentationId: p.id, title: "Тест", difficulty: "medium", choicePerPupil: 5 } });
    const { llm, calls } = fakeLlm({
      choice: (req) => {
        const k = (req.schema as never as { properties: { questions: { minItems: number } } }).properties.questions.minItems;
        const qs = Array.from({ length: k }, () => goodChoice(req));
        qs.forEach((q) => answerTexts.add(q.answer));
        return { questions: qs };
      },
    });
    // Вигаданих слів фальшивого ШІ немає в словнику — тут без перевірки мови (її тести — generate.test.ts).
    const selected = await db.slide.findMany({ where: { presentationId: p.id, included: true }, select: { id: true } });
    // Позначки для наступного тесту змінились, поки ця задача чекала.
    await db.slide.updateMany({ where: { presentationId: p.id }, data: { included: true } });
    await handleGenerate(db, llm, { testId: t.id, slideIds: selected.map((s) => s.id) }, null);
    const test = await db.test.findUniqueOrThrow({ where: { id: t.id }, include: { questions: true } });
    expect(test.status).toBe("ready");
    expect(test.questions).toHaveLength(17);
    expect(test.progressTotal).toBe(17);
    expect(test.shortfall).toBe(0);
    expect(calls.every((c) => !c.req.user.includes("слайда номер 8 "))).toBe(true);
  });
});

test("image-only slide is read with OCR and goes into the test", async () => {
  const { db, teacher } = await seed();
  const dir = mkdtempSync(join(tmpdir(), "files-"));
  const hash = storeFile(new Uint8Array(readFileSync(join(import.meta.dirname, "../fixtures/decks/kartynka.pptx"))), dir);
  const p = await db.presentation.create({ data: { teacherId: teacher.id, title: "Картинки", fileName: "kartynka.pptx", fileHash: hash, format: "pptx" } });
  await handleParse(db, { presentationId: p.id }, dir, mkdtempSync(join(tmpdir(), "ocr-")));
  const slides = await db.slide.findMany({ where: { presentationId: p.id }, orderBy: { n: "asc" } });
  expect(slides[1].text).toBe("");
  expect(slides[1].ocrText).toMatch(/Хлорофіл поглинає/);
  expect(slides[1].included).toBe(true);
}, 60_000);

test("a photo of a page is read with OCR", async () => {
  const { db, teacher } = await seed();
  const dir = mkdtempSync(join(tmpdir(), "files-"));
  const hash = storeFile(new Uint8Array(readFileSync(join(import.meta.dirname, "../fixtures/decks/kartynka.png"))), dir);
  const p = await db.presentation.create({ data: { teacherId: teacher.id, title: "Фото", fileName: "kartynka.png", fileHash: hash, format: "image" } });
  await handleParse(db, { presentationId: p.id }, dir, mkdtempSync(join(tmpdir(), "ocr-")));
  const [slide] = await db.slide.findMany({ where: { presentationId: p.id } });
  expect(slide.ocrText).toMatch(/Хлорофіл поглинає/);
  expect(slide.included).toBe(true);
  expect((await db.presentation.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("ready");
}, 60_000);

test("generation failure marks the test failed instead of 'generating' forever", async () => {
  const { db, teacher } = await seed();
  const p = await db.presentation.create({ data: { teacherId: teacher.id, title: "Т", fileName: "a.pptx", fileHash: "0".repeat(64), format: "pptx", status: "ready" } });
  await db.slide.create({ data: { presentationId: p.id, n: 1, title: "С", text: "Перше речення слайда номер один про важливе явище природи." } });
  const t = await db.test.create({ data: { teacherId: teacher.id, presentationId: p.id, title: "Тест", difficulty: "easy", choicePerPupil: 3 } });
  const broken = { chatJson: async () => Promise.reject(new Error("немає моделі")) };
  await expect(handleGenerate(db, broken, { testId: t.id })).rejects.toThrow("немає моделі");
  expect((await db.test.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("failed");
});
