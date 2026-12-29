/**
 * Зразкові презентації для тестів: `npm run fixtures`.
 *
 * pptxgenjs пише слайди «чистими», тож після нього файл правимо так, як буває
 * в живому PowerPoint: порядок у presentation.xml не збігається з назвами
 * файлів (слайди 3 і 4 переставлено), один слайд прихований, є таблиця.
 */
import { chromium } from "@playwright/test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import PptxGenJS from "pptxgenjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { decks } from "./decks/content.mjs";

type Deck = { file: string; title: string; subtitle: string; slides: [string, string[]][] };
const OUT = join(import.meta.dirname, "decks");
const [foto, khm] = decks as Deck[];

async function photosynthesisPptx() {
  const p = new PptxGenJS();
  p.layout = "LAYOUT_WIDE";
  const t = p.addSlide();
  t.addText(foto.title, { x: 0.5, y: 2.2, w: 12.3, h: 1.4, fontSize: 40, bold: true, align: "center" });
  t.addText(foto.subtitle, { x: 0.5, y: 3.8, w: 12.3, h: 0.8, fontSize: 24, align: "center" });
  foto.slides.forEach(([title, paras], i) => {
    const s = p.addSlide();
    s.addText(title, { x: 0.5, y: 0.3, w: 12.3, h: 1, fontSize: 32, bold: true });
    s.addText(paras.map((text) => ({ text, options: { bullet: true, breakLine: true } })), { x: 0.7, y: 1.5, w: 11.9, h: 5.5, fontSize: 20, valign: "top" });
    if (i === 2) s.addNotes("Нагадати, що без світла фотосинтез не відбувається.");
  });
  const tbl = p.addSlide();
  tbl.addText("Фотосинтез і дихання: порівняння", { x: 0.5, y: 0.3, w: 12.3, h: 1, fontSize: 32, bold: true });
  tbl.addTable(
    [
      ["Ознака", "Фотосинтез", "Дихання"],
      ["Коли відбувається", "Лише на світлі", "Постійно"],
      ["Газ, що поглинається", "Вуглекислий газ", "Кисень"],
    ].map((row) => row.map((text) => ({ text }))),
    { x: 0.7, y: 1.6, w: 11.9, fontSize: 18 },
  );
  const hidden = p.addSlide();
  hidden.addText("Чернетка вчителя — не показувати", { x: 0.5, y: 0.3, w: 12.3, h: 1, fontSize: 32 });
  hidden.addText("Цей текст не має потрапити в питання.", { x: 0.7, y: 1.6, w: 11.9, h: 1, fontSize: 20 });

  const raw = unzipSync(new Uint8Array((await p.write({ outputType: "uint8array" })) as Uint8Array));
  // Слайди 3 і 4 міняємо місцями в порядку показу (файли лишаються slide3/slide4).
  const pres = strFromU8(raw["ppt/presentation.xml"]);
  const ids = [...pres.matchAll(/<p:sldId [^>]*\/>/g)].map((m) => m[0]);
  raw["ppt/presentation.xml"] = strToU8(pres.replace(ids[2] + ids[3], ids[3] + ids[2]));
  // Останній слайд — прихований.
  const lastName = `ppt/slides/slide${ids.length}.xml`;
  raw[lastName] = strToU8(strFromU8(raw[lastName]).replace("<p:sld ", '<p:sld show="0" '));
  writeFileSync(join(OUT, "fotosyntez.pptx"), zipSync(raw));
}

async function historyPdf() {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const pages = [[khm.title, [khm.subtitle]] as [string, string[]], ...khm.slides]
    .map(([title, paras]) => `<section><h1>${esc(title)}</h1>${paras.map((p) => `<p>${esc(p)}</p>`).join("")}</section>`)
    .join("");
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(`<html><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif;margin:0} section{page-break-after:always;padding:40px;height:600px} h1{font-size:32px} p{font-size:20px}</style></head><body>${pages}</body></html>`);
  await page.pdf({ path: join(OUT, "khmelnychchyna.pdf"), width: "1280px", height: "720px", printBackground: false });
  await browser.close();
}

/** Слайд, де текст лише на картинці (скріншот) — для перевірки OCR. */
async function imageOnlyPptx() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 500 } });
  await page.setContent(`<html><head><meta charset="utf-8"></head><body style="margin:0;background:#fff;font-family:Arial,sans-serif;padding:40px">
    <h1 style="font-size:54px;margin:0 0 24px">Пігменти листка</h1>
    <p style="font-size:40px;margin:0">Хлорофіл поглинає червоне і синє світло, а зелене відбиває.</p></body></html>`);
  const png = await page.screenshot({ type: "png" });
  await browser.close();
  const p = new PptxGenJS();
  p.layout = "LAYOUT_WIDE";
  p.addSlide().addText("Картинки на слайдах", { x: 0.5, y: 2.5, w: 12.3, h: 1.4, fontSize: 40, bold: true, align: "center" });
  p.addSlide().addImage({ data: `data:image/png;base64,${png.toString("base64")}`, x: 0.5, y: 1, w: 12, h: 5 });
  writeFileSync(join(OUT, "kartynka.pptx"), new Uint8Array((await p.write({ outputType: "uint8array" })) as Uint8Array));
}

await photosynthesisPptx();
await historyPdf();
await imageOnlyPptx();
console.log("fixtures written to", OUT);
