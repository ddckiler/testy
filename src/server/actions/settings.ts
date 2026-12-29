"use server";

import { revalidatePath } from "next/cache";

import { isValidGradeTable } from "@/lib/scoring/grade12";
import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";

export type SettingsState = { error?: string; ok?: string } | null;

/** Своя таблиця «відсоток → оцінка». Діє на нові уроки, старі оцінки не змінює. */
export async function saveGradeTable(_: SettingsState, form: FormData): Promise<SettingsState> {
  await requireTeacher();
  const table = [0, ...Array.from({ length: 11 }, (_, i) => Number(String(form.get(`g${i + 2}`) ?? "").replace(",", ".")))];
  if (!isValidGradeTable(table)) return { error: "Кожна межа — від 0 до 100 і більша за попередню." };
  const db = await getDb();
  await db.setting.upsert({ where: { key: "grade_table" }, create: { key: "grade_table", value: JSON.stringify(table) }, update: { value: JSON.stringify(table) } });
  revalidatePath("/settings");
  return { ok: "Збережено. Діятиме для нових уроків." };
}

export async function resetGradeTable(): Promise<void> {
  await requireTeacher();
  await (await getDb()).setting.deleteMany({ where: { key: "grade_table" } });
  revalidatePath("/settings");
}
