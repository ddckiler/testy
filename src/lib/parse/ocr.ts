import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

/**
 * Розпізнавання тексту на картинках слайдів (tesseract.js, українська й
 * англійська). Мовні дані — з npm-пакетів @tesseract.js-data/*, кешу — у теці
 * даних: tesseract.js за замовчуванням тягнув би їх з CDN.
 */
export type Ocr = { recognize(image: Uint8Array): Promise<string>; close(): Promise<void> };

const require = createRequire(import.meta.url);

/** tesseract.js бере всі мови з однієї теки — збираємо ukr і eng докупи. */
function prepareLangDir(cacheDir: string): string {
  const dir = join(cacheDir, "lang");
  mkdirSync(dir, { recursive: true });
  for (const lang of ["ukr", "eng"]) {
    const target = join(dir, `${lang}.traineddata.gz`);
    if (existsSync(target)) continue;
    const pkg = dirname(require.resolve(`@tesseract.js-data/${lang}/package.json`));
    copyFileSync(join(pkg, "4.0.0_best_int", `${lang}.traineddata.gz`), target);
  }
  return dir;
}

export async function createOcr(cacheDir: string): Promise<Ocr> {
  const { createWorker } = await import("tesseract.js");
  const langPath = prepareLangDir(cacheDir);
  const worker = await createWorker(["ukr", "eng"], 1, { langPath, cachePath: join(cacheDir, "cache"), gzip: true, cacheMethod: "write" });
  return {
    async recognize(image) {
      const { data } = await worker.recognize(Buffer.from(image));
      return data.text.replace(/[ \t]+/g, " ").replace(/\n{2,}/g, "\n").trim();
    },
    close: () => worker.terminate().then(() => undefined),
  };
}

/** Чи варто читати картинки слайда: тексту під заголовком майже немає, а картинки є. */
export function needsOcr(slide: { title: string; text: string; images: number }): boolean {
  const body = slide.text.replace(slide.title, "").replace(/\s+/g, "");
  return slide.images > 0 && body.length < 60;
}
