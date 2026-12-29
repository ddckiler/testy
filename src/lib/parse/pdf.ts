import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import type { ParsedSlide } from "./types";

const pdfjsRoot = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));

/**
 * PDF → одна сторінка = один слайд. Шрифти й CMap беремо з пакета, не з інтернету.
 *
 * `isEvalSupported: false` (захист від CVE-2024-4367) тут не потрібен: у pdf.js 6
 * прибрали і параметр, і сам шлях через `new Function` — у pdfjs-dist 6.4.299
 * немає жодного з них. Якщо понизите версію до 4.x чи 5.x, поверніть параметр.
 */
export async function parsePdf(data: Uint8Array): Promise<ParsedSlide[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({
    data: new Uint8Array(data),
    disableFontFace: true,
    useSystemFonts: false,
    cMapUrl: join(pdfjsRoot, "cmaps") + "/",
    cMapPacked: true,
    standardFontDataUrl: join(pdfjsRoot, "standard_fonts") + "/",
    verbosity: 0,
  });
  const doc = await task.promise;
  const IMAGE_OPS = new Set([pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintImageMaskXObject]);
  try {
    const slides: ParsedSlide[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const lines: string[] = [];
      let line = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        line += item.str;
        if (item.hasEOL) {
          lines.push(line);
          line = "";
        }
      }
      if (line) lines.push(line);
      const clean = lines.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
      const ops = await page.getOperatorList();
      slides.push({ n, title: clean[0] ?? "", text: clean.join("\n"), notes: "", images: ops.fnArray.filter((op) => IMAGE_OPS.has(op)).length, hidden: false });
      page.cleanup();
    }
    return slides;
  } finally {
    await task.destroy();
  }
}
