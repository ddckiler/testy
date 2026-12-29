import { describe, expect, test } from "vitest";

import { deleteClass, deleteSession, deleteTest, testDeletionBlock } from "@/server/removal";
import { closeSession } from "@/server/sessions";

import { seedLesson } from "../helpers/lesson";

describe("delete what the teacher added and the AI made", () => {
  test("a test: not while its lesson is going or the AI is still writing it; then gone with questions, lessons and grades", async () => {
    const l = await seedLesson();
    await expect(deleteTest(l.db, l.test.id)).rejects.toThrow(/іде урок/);
    await closeSession(l.db, l.session.id);
    await deleteTest(l.db, l.test.id);
    expect(await l.db.test.count({ where: { id: l.test.id } })).toBe(0);
    expect(await l.db.question.count({ where: { testId: l.test.id } })).toBe(0);
    expect(await l.db.session.count({ where: { testId: l.test.id } })).toBe(0);
    expect(await l.db.attempt.count({ where: { sessionId: l.session.id } })).toBe(0);
    // Презентація й клас лишаються.
    expect(await l.db.presentation.count({ where: { id: l.test.presentationId } })).toBe(1);
    expect(await l.db.pupil.count({ where: { classId: l.klass.id } })).toBe(4);

    const generating = await l.db.test.create({ data: { teacherId: l.teacher.id, presentationId: l.test.presentationId, title: "Складається", difficulty: "medium", choicePerPupil: 5, status: "generating" } });
    expect(await testDeletionBlock(l.db, generating.id)).toMatch(/ШІ ще складає/);
  });

  test("a lesson: not while it is going; then gone with the pupils' work, the test stays", async () => {
    const l = await seedLesson();
    await expect(deleteSession(l.db, l.session.id)).rejects.toThrow(/іде урок/);
    await closeSession(l.db, l.session.id);
    await deleteSession(l.db, l.session.id);
    expect(await l.db.session.count({ where: { id: l.session.id } })).toBe(0);
    expect(await l.db.attempt.count({ where: { sessionId: l.session.id } })).toBe(0);
    expect(await l.db.question.count({ where: { testId: l.test.id } })).toBe(17);
  });

  test("a class: not while its lesson is going; then gone with pupils and their lessons, the test stays", async () => {
    const l = await seedLesson();
    await expect(deleteClass(l.db, l.klass.id)).rejects.toThrow(/іде урок/);
    await closeSession(l.db, l.session.id);
    await deleteClass(l.db, l.klass.id);
    expect(await l.db.class.count({ where: { id: l.klass.id } })).toBe(0);
    expect(await l.db.pupil.count({ where: { classId: l.klass.id } })).toBe(0);
    expect(await l.db.session.count({ where: { classId: l.klass.id } })).toBe(0);
    expect(await l.db.test.count({ where: { id: l.test.id } })).toBe(1);
  });
});
