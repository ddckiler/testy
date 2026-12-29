"use server";

import { redirect } from "next/navigation";

import { hashSecret, verifySecret } from "@/lib/auth/password";
import { THROTTLE_RULES, throttleMessage, throttleState } from "@/lib/auth/throttle";
import { signIn, signOut } from "@/server/auth";
import { getDb } from "@/server/db";
import { consumeResetToken, resetTokenValid } from "@/server/password-reset";

export type FormState = { error?: string; ok?: string } | null;

/** Перший запуск: ім'я і пароль вчителя. Другого вчителя так створити не можна. */
export async function setupTeacher(_: FormState, form: FormData): Promise<FormState> {
  const db = await getDb();
  if ((await db.teacher.count()) > 0) redirect("/login");
  const name = String(form.get("name") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (!name || name.length > 80) return { error: "Вкажіть ім'я (до 80 знаків)." };
  if (password.length < 6) return { error: "Пароль — щонайменше 6 знаків." };
  if (password !== String(form.get("confirm") ?? "")) return { error: "Паролі не збігаються." };
  const teacher = await db.teacher.create({ data: { name, passwordHash: await hashSecret(password) } });
  await signIn(teacher);
  redirect("/");
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const db = await getDb();
  const now = new Date();
  const rule = THROTTLE_RULES.TEACHER;
  const recent = await db.authAttempt.findMany({ where: { kind: "TEACHER", key: "local", createdAt: { gt: new Date(now.getTime() - rule.windowMs) } }, orderBy: { createdAt: "desc" }, take: rule.limit });
  const state = throttleState(recent.map((r) => r.createdAt), rule, now);
  if (state.blocked) return { error: throttleMessage(state.retryAfterMs) };
  const teacher = await db.teacher.findFirst({ orderBy: { createdAt: "asc" } });
  if (!teacher || !(await verifySecret(String(form.get("password") ?? ""), teacher.passwordHash))) {
    await db.authAttempt.create({ data: { kind: "TEACHER", key: "local" } });
    return { error: "Неправильний пароль." };
  }
  await signIn(teacher);
  redirect("/");
}

/** Новий пароль за одноразовим ключем від оболонки: старі входи більше не діють, дані лишаються. */
export async function resetPassword(_: FormState, form: FormData): Promise<FormState> {
  if (!resetTokenValid(String(form.get("token") ?? ""))) return { error: "Час вийшов. Ще раз: значок «Ухилес27» біля годинника → «Скинути пароль»." };
  const password = String(form.get("password") ?? "");
  if (password.length < 6) return { error: "Пароль — щонайменше 6 знаків." };
  if (password !== String(form.get("confirm") ?? "")) return { error: "Паролі не збігаються." };
  const db = await getDb();
  const teacher = await db.teacher.findFirst({ orderBy: { createdAt: "asc" } });
  if (!teacher) redirect("/setup");
  const updated = await db.teacher.update({ where: { id: teacher.id }, data: { passwordHash: await hashSecret(password), sessionEpoch: { increment: 1 } } });
  consumeResetToken();
  await db.authAttempt.deleteMany({ where: { kind: "TEACHER", key: "local" } });
  await signIn(updated);
  redirect("/");
}

export async function logout(): Promise<void> {
  await signOut();
  redirect("/login");
}
