import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { signTeacherToken, TEACHER_COOKIE, verifyTeacherToken } from "@/lib/auth/tokens";

import { getDb } from "./db";
import { getSigningKey } from "./keys";

/** Вчитель з куки; кука зі старим поколінням сесій не діє. */
export async function currentTeacher() {
  const db = await getDb();
  const claims = await verifyTeacherToken((await cookies()).get(TEACHER_COOKIE)?.value, await getSigningKey(db));
  if (!claims) return null;
  const teacher = await db.teacher.findUnique({ where: { id: claims.teacherId } });
  return teacher && teacher.sessionEpoch === claims.epoch ? teacher : null;
}

/** Для кожної сторінки й дії: без входу — на вхід, а якщо вчителя ще немає — на перший запуск. */
export async function requireTeacher() {
  const teacher = await currentTeacher();
  if (teacher) return teacher;
  const db = await getDb();
  redirect((await db.teacher.count()) === 0 ? "/setup" : "/login");
}

export async function signIn(teacher: { id: string; sessionEpoch: number }) {
  const db = await getDb();
  (await cookies()).set(TEACHER_COOKIE, await signTeacherToken({ teacherId: teacher.id, epoch: teacher.sessionEpoch }, await getSigningKey(db)), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 30 * 24 * 60 * 60,
  });
}

export async function signOut() {
  (await cookies()).delete(TEACHER_COOKIE);
}
