import { redirect } from "next/navigation";

import { IdCard } from "@/components/id-card";
import { BRAND } from "@/lib/brand";
import { currentTeacher } from "@/server/auth";
import { getDb } from "@/server/db";
import { resetTokenValid } from "@/server/password-reset";

import { LoginForm, ResetForm } from "./login-form";

/** Вхід: посвідчення інструктора й пароль; забутий пароль — новий за ключем від значка програми. */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reset?: string }> }) {
  const db = await getDb();
  if ((await db.teacher.count()) === 0) redirect("/setup");
  const { reset } = await searchParams;
  const resetting = resetTokenValid(reset);
  if (!resetting && (await currentTeacher())) redirect("/");
  const teacher = await db.teacher.findFirst({ orderBy: { createdAt: "asc" }, select: { name: true } });
  return (
    <main className="topo flex min-h-screen flex-col items-center justify-center gap-8 p-8">
      <div className="font-display text-[34px] tracking-[0.04em] text-olive-dk">{BRAND}</div>
      <IdCard name={teacher?.name ?? ""} valid={false} />
      <div className="w-full max-w-[400px] rounded-[14px] border-[1.5px] border-khaki bg-paper/95 p-5">{resetting ? <ResetForm token={reset!} /> : <LoginForm />}</div>
      {!resetting && <p className="max-w-[400px] text-center text-sm text-muted">Забули пароль? Правою кнопкою на значок «{BRAND}» біля годинника (стрілка ^ на панелі завдань) → «Скинути пароль». Класи, тести й оцінки лишаються.</p>}
    </main>
  );
}
