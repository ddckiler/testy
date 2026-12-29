import { zipSync, strToU8 } from "fflate";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import { detectFormat, parsePresentation, UnsupportedFormatError } from "@/lib/parse";
import { blocksToSlides } from "@/lib/parse/document";

const deck = (name: string) => new Uint8Array(readFileSync(join(import.meta.dirname, "../fixtures/decks", name)));

describe("parsePptx", () => {
  test("parsePptx keeps presentation order and marks hidden", async () => {
    const { format, slides } = await parsePresentation(deck("fotosyntez.pptx"));
    expect(format).toBe("pptx");
    expect(slides.map((s) => s.n)).toEqual(Array.from({ length: 17 }, (_, i) => i + 1));
    expect(slides[0].title).toBe("Фотосинтез");
    expect(slides[2].title).toBe("Умови фотосинтезу");
    expect(slides[3].title).toBe("Де відбувається фотосинтез");
    expect(slides.filter((s) => s.hidden).map((s) => s.n)).toEqual([17]);
  });

  test("reads notes and table cells", async () => {
    const { slides } = await parsePresentation(deck("fotosyntez.pptx"));
    expect(slides[2].notes).toBe("Нагадати, що без світла фотосинтез не відбувається.");
    expect(slides[2].text).toContain("Для фотосинтезу потрібні світло, вода, вуглекислий газ і хлорофіл.");
    expect(slides[15].text).toContain("Коли відбувається | Лише на світлі | Постійно");
    expect(slides[1].text.split("\n")).toHaveLength(4);
  });
});

test("parsePdf gives one slide per page with text", async () => {
  const { format, slides } = await parsePresentation(deck("khmelnychchyna.pdf"));
  expect(format).toBe("pdf");
  expect(slides).toHaveLength(15);
  expect(slides[0].title).toBe("Національно-визвольна війна середини XVII століття");
  expect(slides[8].text).toContain("козацький реєстр становив 40 тисяч");
});

test("spreadsheets and unknown files get a hint which formats fit", async () => {
  const xlsx = zipSync({ "xl/workbook.xml": strToU8("<workbook/>"), "[Content_Types].xml": strToU8("<Types/>") });
  expect(detectFormat(xlsx)).toBe("xlsx");
  await expect(parsePresentation(xlsx)).rejects.toBeInstanceOf(UnsupportedFormatError);
  await expect(parsePresentation(new Uint8Array([1, 2, 3]))).rejects.toThrow("Підходять PowerPoint (.pptx, .ppt)");
});

describe("odp and old formats", () => {
  const odp = () =>
    zipSync({
      mimetype: strToU8("application/vnd.oasis.opendocument.presentation"),
      "content.xml": strToU8(`<?xml version="1.0"?><office:document-content><office:body><office:presentation>
<draw:page draw:name="s1"><draw:frame presentation:class="title"><draw:text-box><text:p>Фотосинтез</text:p></draw:text-box></draw:frame><draw:frame><draw:text-box><text:p>Біологія,<text:s/>7 клас</text:p></draw:text-box></draw:frame></draw:page>
<draw:page draw:name="s2"><draw:frame presentation:class="title"><draw:text-box><text:p>Умови фотосинтезу</text:p></draw:text-box></draw:frame><draw:frame><draw:text-box><text:p>Потрібні <text:span>світло</text:span>, вода<text:line-break/>і вуглекислий газ.</text:p></draw:text-box></draw:frame><draw:frame><draw:image xlink:href="Pictures/a.png"/></draw:frame><presentation:notes><draw:frame><draw:text-box><text:p>Нагадати про хлорофіл.</text:p></draw:text-box></draw:frame></presentation:notes></draw:page>
</office:presentation></office:body></office:document-content>`),
    });
  test("parses odp slides, notes and images", async () => {
    const { format, slides } = await parsePresentation(odp());
    expect(format).toBe("odp");
    expect(slides.map((s) => s.title)).toEqual(["Фотосинтез", "Умови фотосинтезу"]);
    expect(slides[1].text).toBe("Умови фотосинтезу\nПотрібні світло, вода і вуглекислий газ.");
    expect(slides[1].notes).toBe("Нагадати про хлорофіл.");
    expect(slides[1].images).toBe(1);
  });
  test("keynote gets a how-to message", async () => {
    const key = zipSync({ "Index/Document.iwa": new Uint8Array([1, 2, 3]) });
    await expect(parsePresentation(key)).rejects.toThrow("Експортуйте його в PowerPoint (.pptx) або PDF");
  });
});

describe("old PowerPoint, Word, text and pictures", () => {
  test("old .ppt (PowerPoint 97–2003, saved by PowerPoint) reads like the same deck in .pptx", async () => {
    const ppt = await parsePresentation(deck("fotosyntez.ppt"));
    const pptx = await parsePresentation(deck("fotosyntez.pptx"));
    expect(ppt.format).toBe("ppt");
    expect(ppt.slides.map((s) => [s.title, s.hidden])).toEqual(pptx.slides.map((s) => [s.title, s.hidden]));
    expect(ppt.slides[5].text).toBe(pptx.slides[5].text);
    // Таблиця — клітинки рядками, а не «клітинка | клітинка», але текст той самий.
    expect(ppt.slides[15].text.split("\n")).toEqual(pptx.slides[15].text.split(/\n| \| /));
  });

  test("Word .docx and old .doc, Writer .odt and text in Windows-1251 split into parts by headings", async () => {
    const titles = ["Тактична медицина", "Алгоритм MARCH", "Турнікет", "Евакуація"];
    for (const [file, format] of [["medytsyna.docx", "docx"], ["medytsyna.doc", "doc"], ["medytsyna.odt", "odt"], ["medytsyna-1251.txt", "txt"]] as const) {
      const r = await parsePresentation(deck(file));
      expect(r.format, file).toBe(format);
      expect(r.slides.map((s) => s.title), file).toEqual(titles);
      expect(r.slides[2].text, file).toContain("Турнікет накладають вище рани на 5–7 сантиметрів");
    }
  });

  test("a long section without headings is cut into parts of up to ~900 characters", () => {
    const para = "Турнікет накладають вище рани на одяг і туго затягують, а на ньому записують час накладання. ".repeat(4);
    const slides = blocksToSlides(Array.from({ length: 6 }, () => ({ text: para, heading: false })));
    expect(slides.length).toBeGreaterThan(1);
    expect(slides.every((s) => s.text.length < 1300)).toBe(true);
  });

  // Пункти списку «• Діаметр…», «* Маса…» — не заголовки: назва предмета лишається при своїх характеристиках.
  test("list items are not headings: spec lists split by item name", async () => {
    const specs = "Марс\n • Діаметр: 6779 км\n * Маса: 0,107 маси Землі / 6,4×10²³ кг\n * Рік: 687 земних діб\n\nМарс II\n * Діаметр: 12 км (середній)\n * Період обертання: 30 годин / 1,3 доби\n\nВенера\n - Діаметр: 12 104 км\n - Відстань до Сонця: 108 млн км\n - Рік: 225 земних діб\n";
    const { slides } = await parsePresentation(Buffer.from(specs));
    expect(slides.map((s) => s.title)).toEqual(["Марс", "Марс II", "Венера"]);
    expect(slides[2].text).toContain("Відстань до Сонця: 108 млн км");
  });

  test.each(["le", "be"] as const)("reads Ukrainian TXT saved as UTF-16%s with a BOM", async (order) => {
    const text = "Тактична медицина\r\nТурнікет накладають вище рани на 5–7 сантиметрів.\r\nЧас накладання записують одразу.";
    const data = Buffer.from("\ufeff" + text, "utf16le");
    if (order === "be") data.swap16();
    const result = await parsePresentation(data);
    expect(result.format).toBe("txt");
    expect(result.slides).toHaveLength(1);
    expect(result.slides[0].title).toBe("Тактична медицина");
    expect(result.slides[0].text).toBe(text.replace(/\r\n/g, "\n"));
  });

  test("BOM alone does not make binary or damaged UTF-16 a text file", () => {
    expect(detectFormat(Buffer.from("\ufeff\0\0\0\0\0\0\0\0", "utf16le"))).toBeNull();
    expect(detectFormat(new Uint8Array([0xff, 0xfe, 0x41]))).toBeNull();
    expect(detectFormat(new Uint8Array([0xff, 0xfe, 0x00, 0xd8]))).toBeNull();
  });

  test.each(["", "\ufeff"])("still reads UTF-8 TXT with BOM %j", async (bom) => {
    const text = "Тактична медицина\nТурнікет накладають вище рани на 5–7 сантиметрів.";
    const result = await parsePresentation(Buffer.from(bom + text, "utf8"));
    expect(result.slides[0].text).toBe(text);
  });

  // справжні текстові файли, які програма відкидала ще при завантаженні («Цей файл не вдалося прочитати»).
  test.each([
    ["one word in Windows-1251 (4 bytes)", Buffer.from([0xd2, 0xe5, 0xf1, 0xf2]), "Тест"],
    ["a few characters in UTF-8", Buffer.from("Fe-56", "utf8"), "Fe-56"],
    ["mostly numbers", Buffer.from("Дати\n1648 — 1657\n1654\n1991 — 2014, 2022\n1918, 1919, 1920", "utf8"), "1648 — 1657"],
    ["UTF-16 without a BOM", Buffer.from("Тактична медицина\r\nТурнікет накладають вище рани на 5–7 сантиметрів.", "utf16le"), "Турнікет накладають вище рани"],
    ["UTF-16 with a stray byte at the end", Buffer.concat([Buffer.from("\ufeffТурнікет накладають вище рани.", "utf16le"), Buffer.from([0x0a])]), "Турнікет накладають вище рани."],
    ["DOS end-of-file mark", Buffer.concat([Buffer.from("Турнікет накладають вище рани.\r\n", "utf8"), Buffer.from([0x1a])]), "Турнікет накладають вище рани."],
  ])("reads a real text file: %s", async (_, data, expected) => {
    const result = await parsePresentation(data);
    expect(result.format).toBe("txt");
    expect(result.slides.map((s) => s.text).join("\n")).toContain(expected);
    expect(result.slides.map((s) => s.text).join("\n")).not.toMatch(/[\u0000-\u0008\u000e-\u001f\ufffd]/);
  });

  test("text pasted from PowerPoint or an old Mac: vertical tabs, page breaks and lone CR are line breaks", async () => {
    const text = "Тактична медицина\vТурнікет накладають вище рани на 5–7 сантиметрів.\fЕвакуація\rПораненого виносять у безпечне місце й передають медикам.";
    const result = await parsePresentation(Buffer.from(text, "utf8"));
    expect(result.slides.map((s) => s.title)).toEqual(["Тактична медицина", "Евакуація"]);
  });

  test.each(["PKM (кулемет)", "BM-21 «Град»", "GIF8 і BMP"])("a text that starts like an archive or a picture is still a text: %s", async (start) => {
    const text = `${start} — це приклад з конспекту. Далі йде звичайний текст уроку про будову та призначення.`;
    const result = await parsePresentation(Buffer.from(text, "utf8"));
    expect(result.format).toBe("txt");
    expect(result.slides[0].text).toBe(text);
  });

  test("real BMP and GIF pictures are still pictures", () => {
    const bmp = Buffer.alloc(64);
    bmp.write("BM");
    bmp.writeUInt32LE(64, 2);
    bmp.writeUInt32LE(54, 10);
    expect(detectFormat(bmp)).toBe("image");
    expect(detectFormat(Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(32)]))).toBe("image");
  });

  test("a file without letters is still not a text to make questions from", () => {
    expect(detectFormat(Buffer.from("\n\n   \n\n\n\n\n\n", "utf8"))).toBeNull();
    expect(detectFormat(Buffer.from("1648 1654 1991", "utf8"))).toBeNull();
    // Двійковий файл без відомого підпису: керівні байти, а не текст.
    expect(detectFormat(Uint8Array.from({ length: 2048 }, (_, i) => (i * 97 + 13) % 256))).toBeNull();
  });

  test("a picture is one slide for OCR", async () => {
    const r = await parsePresentation(deck("kartynka.png"));
    expect(r.format).toBe("image");
    expect(r.slides).toEqual([{ n: 1, title: "", text: "", notes: "", images: 1, hidden: false }]);
  });
});
