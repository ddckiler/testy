import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import { storeFile } from "@/server/files";
import { deletePresentation, deletionBlock, setArchived } from "@/server/presentations";
import { closeSession } from "@/server/sessions";

import { seedLesson } from "../helpers/lesson";

describe("tidy up presentations", () => {
  test("archive and back: hidden from the list, tests and grades stay", async () => {
    const l = await seedLesson();
    const id = l.test.presentationId;
    expect((await setArchived(l.db, id, true, new Date("2026-10-24T20:00:00Z"))).archivedAt?.toISOString()).toBe("2026-10-24T20:00:00.000Z");
    expect(await l.db.test.count({ where: { presentationId: id } })).toBe(1);
    expect((await setArchived(l.db, id, false)).archivedAt).toBeNull();
  });

  test("not while a lesson from it is going; afterwards — gone with its tests, lessons and grades", async () => {
    const l = await seedLesson();
    const id = l.test.presentationId;
    expect(await deletionBlock(l.db, id)).toMatch(/іде урок/);
    await expect(deletePresentation(l.db, id)).rejects.toThrow(/іде урок/);
    await closeSession(l.db, l.session.id);
    expect(await deletionBlock(l.db, id)).toBeNull();
    await deletePresentation(l.db, id);
    expect(await l.db.presentation.count({ where: { id } })).toBe(0);
    expect(await l.db.test.count({ where: { id: l.test.id } })).toBe(0);
    expect(await l.db.session.count({ where: { id: l.session.id } })).toBe(0);
    expect(await l.db.attempt.count({ where: { sessionId: l.session.id } })).toBe(0);
    // Клас з учнями лишається: він не з презентації.
    expect(await l.db.pupil.count({ where: { classId: l.klass.id } })).toBe(4);
  });

  test("without lessons: gone with its slides, tests and questions; the file too, unless another presentation shares it", async () => {
    const l = await seedLesson();
    const dir = mkdtempSync(join(tmpdir(), "testy-files-"));
    const hash = storeFile(new TextEncoder().encode("слайди"), dir);
    const make = () => l.db.presentation.create({ data: { teacherId: l.teacher.id, title: "Тактична медицина", fileName: "med.pptx", fileHash: hash, format: "pptx", status: "ready", slides: { create: [{ n: 1, title: "Турнікет", text: "Турнікет" }] } } });
    const a = await make();
    const b = await make();
    const t = await l.db.test.create({ data: { teacherId: l.teacher.id, presentationId: a.id, title: "Медицина", difficulty: "medium", choicePerPupil: 5, status: "ready", questions: { create: [{ type: "choice", level: 1, text: "Що накладають?", answer: "Турнікет", distractors: "[]" }] } } });

    await deletePresentation(l.db, a.id, dir);
    expect(await l.db.presentation.count({ where: { id: a.id } })).toBe(0);
    expect(await l.db.test.count({ where: { id: t.id } })).toBe(0);
    expect(await l.db.question.count({ where: { testId: t.id } })).toBe(0);
    expect(await l.db.slide.count({ where: { presentationId: a.id } })).toBe(0);
    expect(existsSync(join(dir, hash))).toBe(true);

    await deletePresentation(l.db, b.id, dir);
    expect(existsSync(join(dir, hash))).toBe(false);
  });

  test("not while the AI is still working on it", async () => {
    const l = await seedLesson();
    const p = await l.db.presentation.create({ data: { teacherId: l.teacher.id, title: "Нова", fileName: "n.pdf", fileHash: "0".repeat(64), format: "pdf", status: "parsing" } });
    expect(await deletionBlock(l.db, p.id)).toMatch(/ШІ ще працює/);
    await l.db.presentation.update({ where: { id: p.id }, data: { status: "ready" } });
    await l.db.test.create({ data: { teacherId: l.teacher.id, presentationId: p.id, title: "Складається", difficulty: "medium", choicePerPupil: 5, status: "generating" } });
    expect(await deletionBlock(l.db, p.id)).toMatch(/ШІ ще працює/);
  });
});
