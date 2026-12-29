"use server";

import { redirect } from "next/navigation";

import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";
import { importHash, previewImport, type ImportState } from "@/server/import-preview";
import { importMaterials, parseMaterials, MATERIALS_MAX } from "@/server/materials";

export async function importMaterialsFile(_: ImportState, form: FormData): Promise<ImportState> {
  const teacher = await requireTeacher();
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Виберіть комплект презентації (.testy)." };
  if (file.size > MATERIALS_MAX) return { error: "Комплект перевищує 55 МБ." };
  let id: string;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    const db = await getDb();
    const { manifest } = parseMaterials(data);
    if (form.get("intent") !== "confirm" || form.get("hash") !== importHash(data)) {
      return { preview: await previewImport(db, teacher.id, data, manifest.presentation.title, manifest.banks, manifest.slides.length) };
    }
    const p = await importMaterials(db, teacher.id, data);
    id = p.id;
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Не вдалося імпортувати комплект." };
  }
  redirect(`/presentations/${id}`);
}
