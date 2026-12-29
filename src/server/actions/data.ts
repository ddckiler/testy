"use server";

import { revalidatePath } from "next/cache";

import { requireTeacher } from "@/server/auth";
import { ensureAutomaticBackup, stageAutomaticRestore } from "@/server/automatic-backup";
import { looksLikeOurDb, newSchoolYear, stageRestore } from "@/server/backup";
import { getDb } from "@/server/db";

export type DataState = { error?: string; ok?: string } | null;

export async function saveAutomaticCopy(): Promise<DataState> {
  await requireTeacher();
  try {
    const id = await ensureAutomaticBackup(await getDb(), { force: true });
    revalidatePath("/settings");
    return id ? { ok: "Копію бази й оригіналів презентацій збережено." } : { error: "Зараз створюється інша копія. Спробуйте трохи пізніше." };
  } catch { return { error: "Не вдалося зберегти копію. Перевірте вільне місце на диску та доступ до файлів презентацій." }; }
}

export async function restoreAutomaticCopy(_: DataState, form: FormData): Promise<DataState> {
  await requireTeacher();
  if (form.get("confirm") !== "yes") return { error: "Підтвердьте заміну поточних даних копією." };
  const db = await getDb();
  if (await db.session.count({ where: { status: "open" } }) || await db.job.count({ where: { status: "running" } })) return { error: "Спершу завершіть поточний урок і дочекайтеся завершення роботи ШІ." };
  try { await stageAutomaticRestore(String(form.get("copy") ?? "")); }
  catch { return { error: "Не вдалося підготувати копію до відновлення. Вона могла бути пошкоджена або вже прибрана; оновіть сторінку чи виберіть іншу." }; }
  return { ok: "Копію підготовлено. Закрийте програму й відкрийте знову — дані відновляться. Поточна база також збережеться перед заміною." };
}

export async function restoreFromFile(_: DataState, form: FormData): Promise<DataState> {
  await requireTeacher();
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Виберіть файл копії (.db)." };
  const data = new Uint8Array(await file.arrayBuffer());
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const probe = join(mkdtempSync(join(tmpdir(), "testy-restore-")), "probe.db");
  writeFileSync(probe, data);
  if (!looksLikeOurDb(probe)) return { error: "Це не копія цієї програми." };
  stageRestore(data);
  return { ok: "Копію прийнято. Закрийте програму і відкрийте знову — дані відновляться, а теперішні збережуться в копіях." };
}

export async function startNewYear(_: DataState, form: FormData): Promise<DataState> {
  await requireTeacher();
  if (String(form.get("confirm") ?? "").trim().toLowerCase() !== "так") return { error: "Щоб підтвердити, напишіть «так»." };
  const db = await getDb();
  if (await db.session.count({ where: { status: "open" } })) return { error: "Спершу завершіть тест, що зараз іде." };
  await newSchoolYear(db);
  revalidatePath("/", "layout");
  return { ok: "Готово: учнів і оцінки минулого року стерто, копія — у теці копій. Тести й презентації лишилися." };
}

export async function saveWifi(_: DataState, form: FormData): Promise<DataState> {
  await requireTeacher();
  const ssid = String(form.get("ssid") ?? "").trim().slice(0, 32);
  const password = String(form.get("password") ?? "").slice(0, 63);
  const db = await getDb();
  if (!ssid) {
    await db.setting.deleteMany({ where: { key: "wifi" } });
    revalidatePath("/settings");
    return { ok: "Wi-Fi класу прибрано." };
  }
  await db.setting.upsert({ where: { key: "wifi" }, create: { key: "wifi", value: JSON.stringify({ ssid, password }) }, update: { value: JSON.stringify({ ssid, password }) } });
  revalidatePath("/settings");
  return { ok: "Збережено: на уроці буде QR-код для підключення до Wi-Fi." };
}
