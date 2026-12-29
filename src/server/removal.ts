import type { Db } from "./db";

/**
 * Видалити все, що вчитель додав і що склав ШІ: тест, урок з оцінками, клас.
 * Разом з тестом зникають його питання й уроки, з уроком — роботи учнів і оцінки, з класом —
 * учні та їхні уроки. Не можна лише поки йде урок (учні саме пишуть) чи ШІ ще складає тест.
 */
export const LESSON_GOING = "Зараз іде урок — спершу завершіть його (чи скасуйте збір).";

export async function testDeletionBlock(db: Db, testId: string): Promise<string | null> {
  const t = await db.test.findUnique({ where: { id: testId }, select: { status: true } });
  if (!t) return "Тест не знайдено.";
  if (t.status === "draft" || t.status === "generating") return "ШІ ще складає цей тест — зачекайте, поки закінчить.";
  if (await db.session.count({ where: { testId, status: "open" } })) return LESSON_GOING;
  return null;
}

export async function deleteTest(db: Db, testId: string): Promise<void> {
  const block = await testDeletionBlock(db, testId);
  if (block) throw new Error(block);
  await db.test.delete({ where: { id: testId } });
}

export async function sessionDeletionBlock(db: Db, sessionId: string): Promise<string | null> {
  const s = await db.session.findUnique({ where: { id: sessionId }, select: { status: true } });
  if (!s) return "Урок не знайдено.";
  return s.status === "open" ? LESSON_GOING : null;
}

export async function deleteSession(db: Db, sessionId: string): Promise<void> {
  const block = await sessionDeletionBlock(db, sessionId);
  if (block) throw new Error(block);
  await db.session.delete({ where: { id: sessionId } });
}

export async function classDeletionBlock(db: Db, classId: string): Promise<string | null> {
  if (!(await db.class.count({ where: { id: classId } }))) return "Клас не знайдено.";
  return (await db.session.count({ where: { classId, status: "open" } })) ? LESSON_GOING : null;
}

export async function deleteClass(db: Db, classId: string): Promise<void> {
  const block = await classDeletionBlock(db, classId);
  if (block) throw new Error(block);
  await db.class.delete({ where: { id: classId } });
}
