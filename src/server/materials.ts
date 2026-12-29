import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { z } from "zod";

import { bankFileSchema } from "@/lib/questions/bank-file";

import { bankData, questionData } from "./bank-data";
import type { Db } from "./db";
import { readStoredFile, storeFile } from "./files";

const MB = 1024 * 1024;
export const MATERIALS_MAX = 55 * MB;
const manifestSchema = z.object({
  format: z.literal("testy-materials"), version: z.literal(1),
  presentation: z.object({ title: z.string().min(1).max(120), fileName: z.string().max(200), format: z.string().min(1).max(30) }),
  slides: z.array(z.object({ n: z.number().int().positive(), title: z.string(), text: z.string(), notes: z.string(), ocrText: z.string(), images: z.number().int().nonnegative(), included: z.boolean() })).max(5000)
    .refine((slides) => new Set(slides.map((s) => s.n)).size === slides.length),
  banks: z.array(bankFileSchema).max(100),
});

/** Комплект містить лише навчальні матеріали; всі ідентифікатори створюються заново. */
export async function exportMaterials(db: Db, teacherId: string, id: string, dir?: string): Promise<Uint8Array> {
  const p = await db.presentation.findFirst({ where: { id, teacherId }, include: { slides: { orderBy: { n: "asc" } }, tests: { include: { questions: { orderBy: { createdAt: "asc" } } } } } });
  if (!p) throw new Error("Презентацію не знайдено.");
  if (p.status !== "ready" || p.tests.some((t) => t.status === "draft" || t.status === "generating")) throw new Error("Дочекайтеся завершення читання презентації й складання питань.");
  const manifest = manifestSchema.parse({
    format: "testy-materials", version: 1,
    presentation: { title: p.title, fileName: p.fileName, format: p.format },
    slides: p.slides,
    banks: p.tests.filter((t) => t.questions.some((q) => q.status === "active")).map((t) => bankData(t, p.title)),
  });
  const metadata = strToU8(JSON.stringify(manifest));
  if (metadata.length > 5 * MB) throw new Error("Забагато матеріалів для одного файлу. Експортуйте банки питань окремо.");
  const files: Record<string, Uint8Array> = { "materials.json": metadata };
  if (p.fileHash) {
    files["source"] = readStoredFile(p.fileHash, dir);
    if (files.source.length > 50 * MB) throw new Error("Оригінал презентації перевищує 50 МБ.");
  }
  const data = zipSync(files, { level: 1 });
  if (data.length > MATERIALS_MAX) throw new Error("Комплект перевищує 55 МБ. Експортуйте банки окремо.");
  return data;
}

export function parseMaterials(data: Uint8Array) {
  if (data.length > MATERIALS_MAX) throw new Error("Комплект перевищує 55 МБ.");
  let files: Record<string, Uint8Array>;
  let manifest: z.infer<typeof manifestSchema>;
  try {
    const names = new Set<string>();
    files = unzipSync(data, { filter: (f) => {
      const limit = f.name === "materials.json" ? 5 * MB : f.name === "source" ? 50 * MB : 0;
      if (!limit || names.has(f.name) || f.originalSize > limit) throw new Error("Неприпустимий вміст комплекту.");
      names.add(f.name);
      return true;
    } });
    manifest = manifestSchema.parse(JSON.parse(strFromU8(files["materials.json"])));
  } catch {
    throw new Error("Комплект пошкоджений або з іншої програми. Виберіть файл .testy.");
  }
  return { manifest, source: files.source };
}

export async function importMaterials(db: Db, teacherId: string, data: Uint8Array, dir?: string) {
  const { manifest, source } = parseMaterials(data);
  const fileHash = source ? storeFile(source, dir) : "";
  return db.presentation.create({ data: {
    teacherId, ...manifest.presentation, fileHash, status: "ready",
    slides: { create: manifest.slides },
    tests: { create: manifest.banks.map((bank) => ({
      teacherId, ...bank.test, status: "ready", progressDone: bank.questions.length, progressTotal: bank.questions.length,
      questions: { create: bank.questions.map(questionData) },
    })) },
  } });
}
