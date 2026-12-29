"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { detectFormat } from "@/lib/parse/detect";
import { FORMATS_HINT, isReadable } from "@/lib/parse/formats";
import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";
import { storeFile } from "@/server/files";
import { enqueue } from "@/server/jobs";
import { deletePresentation, deletionBlock, setArchived } from "@/server/presentations";

export type UploadState = { error?: string } | null;

const MAX_BYTES = 50 * 1024 * 1024;

/** Завантаження презентації: файл — у теку даних під хешем, розбір — у worker. */
export async function uploadPresentation(_: UploadState, form: FormData): Promise<UploadState> {
  const teacher = await requireTeacher();
  // Вставлений текст — те саме, що txt-файл; назва — перший рядок.
  const pasted = String(form.get("text") ?? "").trim();
  if (form.has("text") && !pasted) return { error: "Вставте текст конспекту." };
  const file = pasted ? new File([pasted], `${pasted.split(/\r?\n/, 1)[0].trim().slice(0, 100)}.txt`) : form.get("file");
  if (!(file instanceof File) || !file.name) return { error: "Виберіть файл презентації." };
  // Блокнот Windows 11 тримає незбережений текст у собі, а файл на диску лишається порожнім.
  if (file.size === 0) return { error: `Файл «${file.name}» порожній (0 байт): текст у ньому не збережено. ${/\.txt$/i.test(file.name) ? "Відкрийте його в Блокноті, натисніть Ctrl+S" : "Відкрийте його, збережіть ще раз"} і завантажте знову.` };
  if (file.size > MAX_BYTES) return { error: "Файл більший за 50 МБ. Збережіть презентацію без відео або як PDF." };
  const data = new Uint8Array(await file.arrayBuffer());
  const format = detectFormat(data);
  if (!isReadable(format)) {
    // Текстовий файл без жодної літери (порожній, самі цифри) — це не «непрочитаний формат».
    if (format === null && pasted) return { error: "У вставленому немає жодної літери — вставте текст конспекту." };
    if (format === null && /\.txt$/i.test(file.name)) return { error: "У цьому текстовому файлі немає тексту, з якого можна скласти питання. Відкрийте його в Блокноті, перевірте, що текст на місці, і збережіть ще раз." };
    const what = format === "xlsx" || format === "xls" || format === "ods" ? "Це таблиця" : format === "key" ? "Це файл Keynote — експортуйте його в PowerPoint чи PDF" : format === "rtf" ? "Це RTF — збережіть його як Word (.docx)" : "Цей файл не вдалося прочитати";
    return { error: `${what}. ${FORMATS_HINT}` };
  }
  const db = await getDb();
  const p = await db.presentation.create({
    data: { teacherId: teacher.id, title: file.name.replace(/\.[^.]+$/, "").trim().slice(0, 120) || "Презентація", fileName: file.name.slice(0, 200), fileHash: storeFile(data), format },
  });
  await enqueue(db, "parse", { presentationId: p.id });
  redirect(`/presentations/${p.id}`);
}

export async function toggleSlide(form: FormData): Promise<void> {
  const teacher = await requireTeacher();
  const db = await getDb();
  const slide = await db.slide.findUnique({ where: { id: String(form.get("slideId")) }, include: { presentation: true } });
  if (!slide || slide.presentation.teacherId !== teacher.id) return;
  await db.slide.update({ where: { id: slide.id }, data: { included: !slide.included } });
  revalidatePath(`/presentations/${slide.presentationId}`);
}

async function ownPresentation(form: FormData) {
  const teacher = await requireTeacher();
  const db = await getDb();
  const p = await db.presentation.findFirst({ where: { id: String(form.get("presentationId")), teacherId: teacher.id } });
  return { db, p };
}

/** В архів і назад: з головного списку прибирається, тести й оцінки лишаються. */
export async function archivePresentation(form: FormData): Promise<void> {
  const { db, p } = await ownPresentation(form);
  if (!p) return;
  await setArchived(db, p.id, form.get("archive") === "1");
  revalidatePath("/presentations");
  revalidatePath(`/presentations/${p.id}`);
}

export type RemoveState = { error?: string } | null;

/** Видалити — разом з тестами й уроками з неї; не можна лише поки йде урок чи ШІ працює. */
export async function removePresentation(_: RemoveState, form: FormData): Promise<RemoveState> {
  const { db, p } = await ownPresentation(form);
  if (!p) return { error: "Презентацію не знайдено." };
  const block = await deletionBlock(db, p.id);
  if (block) return { error: block };
  await deletePresentation(db, p.id);
  revalidatePath("/presentations");
  redirect("/presentations");
}
