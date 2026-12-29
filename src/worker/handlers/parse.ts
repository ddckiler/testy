import { join } from "node:path";

import { parsePresentation, UnsupportedFormatError, type ParsedSlide } from "@/lib/parse";
import { createOcr, needsOcr } from "@/lib/parse/ocr";
import { pptxSlideImages } from "@/lib/parse/pptx";
import type { Db } from "@/server/db";
import { readStoredFile } from "@/server/files";
import { dataDir } from "@/server/paths";

/**
 * Слайди, де текст лише на картинці (скріншот, фото дошки), читаємо OCR:
 * до трьох найбільших картинок на слайд. Без цього з таких слайдів не було б питань.
 */
async function ocrSlides(format: string, data: Uint8Array, slides: ParsedSlide[], cacheDir: string): Promise<Map<number, string>> {
  const result = new Map<number, string>();
  const wanted = slides.filter((s) => !s.hidden && needsOcr(s));
  if ((format !== "pptx" && format !== "image") || !wanted.length) return result;
  // Картинка (JPG, PNG) — сама і є єдиним «слайдом».
  const images = format === "image" ? new Map([[1, [data]]]) : pptxSlideImages(data);
  const ocr = await createOcr(cacheDir);
  try {
    for (const s of wanted) {
      const imgs = (images.get(s.n) ?? []).sort((a, b) => b.length - a.length).slice(0, 3);
      const texts = [];
      for (const img of imgs) texts.push(await ocr.recognize(img).catch(() => ""));
      const text = texts.filter(Boolean).join("\n");
      if ((text.match(/\p{L}/gu) ?? []).length >= 20) result.set(s.n, text);
    }
  } finally {
    await ocr.close();
  }
  return result;
}

/** Розбір завантаженої презентації: слайди в порядку показу, приховані — не в тесті. */
export async function handleParse(db: Db, payload: { presentationId: string }, filesDir?: string, ocrCache = join(dataDir(), "ocr")): Promise<void> {
  const p = await db.presentation.update({ where: { id: payload.presentationId }, data: { status: "parsing", error: null } });
  try {
    const data = readStoredFile(p.fileHash, filesDir);
    const { format, slides } = await parsePresentation(data);
    const ocr = await ocrSlides(format, data, slides, ocrCache).catch((err) => (console.error("OCR не вдалося", err), new Map<number, string>()));
    const ok = slides.length > 0 && (format !== "image" || ocr.size > 0);
    const empty = format === "image" ? "На картинці не вдалося розпізнати текст. Потрібне чітке фото чи знімок екрана з текстом." : "У файлі немає тексту, з якого можна скласти питання.";
    await db.$transaction([
      db.slide.deleteMany({ where: { presentationId: p.id } }),
      db.slide.createMany({ data: slides.map((s) => ({ presentationId: p.id, n: s.n, title: s.title, text: s.text, notes: s.notes, ocrText: ocr.get(s.n) ?? "", images: s.images, included: !s.hidden && (s.text.trim().length > 0 || ocr.has(s.n)) })) }),
      db.presentation.update({ where: { id: p.id }, data: { status: ok ? "ready" : "failed", format, error: ok ? null : empty } }),
    ]);
  } catch (err) {
    const message = err instanceof UnsupportedFormatError ? err.message : "Не вдалося прочитати файл — можливо, він пошкоджений. Збережіть його ще раз як PPTX чи PDF.";
    await db.presentation.update({ where: { id: p.id }, data: { status: "failed", error: message } });
    if (!(err instanceof UnsupportedFormatError)) throw err;
  }
}
