import { strFromU8 } from "fflate";

import { readCfb } from "./cfb";
import { paragraphText } from "./odp";
import { textLines } from "./text";
import type { ParsedSlide } from "./types";
import { unzipBounded } from "./unzip";

/**
 * Документи замість презентацій: Word (.docx, .doc), LibreOffice Writer (.odt), текст (.txt).
 * Слайдів у них немає, тож ділимо на частини: нова — з кожного заголовка, а довгий розділ —
 * шматками до ~900 знаків, щоб ШІ бачив кожну частину цілою, як слайд.
 */
export type Block = { text: string; heading: boolean };

const MAX_PART = 900;

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** Перше речення чи до 80 знаків — заголовок частини без заголовка. */
function firstWords(text: string): string {
  const sentence = text.match(/^.{10,80}?[.!?](?=\s|$)/)?.[0] ?? text;
  return sentence.length > 80 ? `${sentence.slice(0, 77).replace(/\s+\S*$/, "")}…` : sentence;
}

export function blocksToSlides(input: Block[]): ParsedSlide[] {
  // Заголовків стилем немає (документ набрано звичайним текстом) — угадуємо їх.
  const blocks = input.some((b) => b.heading) ? input : guessHeadings(input.map((b) => b.text));
  const parts: { title: string; lines: string[]; size: number }[] = [];
  let cur: (typeof parts)[number] | null = null;
  for (const b of blocks) {
    const text = clean(b.text);
    if (!text) continue;
    if (b.heading) {
      // Заголовок одразу після заголовка (розділ → підрозділ) — підрозділ веде далі.
      if (cur && !cur.lines.length) cur.title = text;
      else parts.push((cur = { title: text, lines: [], size: 0 }));
      continue;
    }
    if (!cur || (cur.size + text.length > MAX_PART && cur.lines.length)) parts.push((cur = { title: cur?.title ?? "", lines: [], size: 0 }));
    cur.lines.push(text);
    cur.size += text.length;
  }
  return parts
    .filter((p) => p.lines.length)
    .map((p, i) => ({ n: i + 1, title: p.title || firstWords(p.lines[0]), text: [p.title, ...p.lines].filter(Boolean).join("\n"), notes: "", images: 0, hidden: false }));
}

/**
 * Без стилів (старий .doc, текст) заголовок угадуємо: короткий рядок без крапки в кінці,
 * після якого йде звичайний текст. Пункт списку («• Калібр…», «- Вага…») — не заголовок, а рядок
 * під ним: інакше списки характеристик дробились на пункти, а назва предмета губилась.
 */
const BULLET = /^[•*·▪◦‣–—-]\s/;

export function guessHeadings(lines: string[]): Block[] {
  const texts = lines.map(clean).filter(Boolean);
  return texts.map((text, i) => {
    const next = texts[i + 1];
    const words = text.split(" ").length;
    const heading = !!next && !BULLET.test(text) && text.length <= 80 && words <= 12 && /\p{L}/u.test(text) && !/[.,;:!?…»"]$/.test(text) && next.length > text.length;
    return { text, heading };
  });
}

const decodeXml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&");

/** Word .docx: абзаци <w:p>, заголовок — за стилем («Heading 1», «Заголовок 1», «Title») чи рівнем у змісті. */
export function parseDocx(data: Uint8Array): ParsedSlide[] {
  const files = unzipBounded(data, (f) => f.name === "word/document.xml" || f.name === "word/styles.xml");
  if (!files["word/document.xml"]) throw new Error("У файлі немає word/document.xml");
  const doc = strFromU8(files["word/document.xml"]);
  const styles = files["word/styles.xml"] ? strFromU8(files["word/styles.xml"]) : "";
  const headingStyles = new Set<string>();
  for (const m of styles.matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g)) {
    const name = m[2].match(/<w:name w:val="([^"]+)"/)?.[1] ?? "";
    if (/^(heading|заголовок|title|назва)\b/i.test(name) || /<w:outlineLvl\b/.test(m[2])) headingStyles.add(m[1]);
  }
  const body = doc.match(/<w:body\b[\s\S]*<\/w:body>/)?.[0] ?? doc;
  const blocks = [...body.matchAll(/<w:p\b[^>]*\/>|<w:p\b[\s\S]*?<\/w:p>/g)].map(([p]) => {
    const style = p.match(/<w:pStyle w:val="([^"]+)"/)?.[1];
    const text = [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(?:tab|br|cr)\b[^>]*\/>/g)].map((x) => (x[1] === undefined ? " " : decodeXml(x[1]))).join("");
    return { text, heading: (style !== undefined && headingStyles.has(style)) || /<w:outlineLvl\b/.test(p) };
  });
  return blocksToSlides(blocks);
}

/** LibreOffice Writer .odt: <text:h> — заголовки, <text:p> — абзаци. */
export function parseOdt(data: Uint8Array): ParsedSlide[] {
  const files = unzipBounded(data, (f) => f.name === "content.xml");
  if (!files["content.xml"]) throw new Error("У файлі немає content.xml");
  const xml = strFromU8(files["content.xml"]);
  const body = xml.match(/<office:text\b[\s\S]*<\/office:text>/)?.[0] ?? xml;
  const blocks = [...body.matchAll(/<text:(p|h)\b[^>]*\/>|<text:(p|h)\b[^>]*>([\s\S]*?)<\/text:\2>/g)].map((m) => ({ text: paragraphText(m[3] ?? ""), heading: m[2] === "h" }));
  return blocksToSlides(blocks);
}

export function parseTxt(data: Uint8Array): ParsedSlide[] {
  return blocksToSlides(guessHeadings(textLines(data)));
}

/**
 * Старий Word 97–2003 (.doc), [MS-DOC]: текст — шматками (piece table) у потоці WordDocument,
 * таблиця шматків — у потоці 0Table чи 1Table. Шматок або UTF-16, або 8-бітний (cp1252).
 */
export function parseDoc(file: Uint8Array): ParsedSlide[] {
  const streams = readCfb(file);
  const word = streams.get("WordDocument");
  if (!word || word.length < 0x1aa) throw new Error("У файлі немає потоку WordDocument");
  const wv = new DataView(word.buffer, word.byteOffset, word.byteLength);
  if (wv.getUint16(0, true) !== 0xa5ec) throw new Error("Невідомий формат Word");
  const table = streams.get(wv.getUint16(0x0a, true) & 0x0200 ? "1Table" : "0Table");
  if (!table) throw new Error("У файлі немає таблиці шматків");
  const ccpText = wv.getUint32(0x4c, true);
  const fcClx = wv.getUint32(0x1a2, true);
  const lcbClx = wv.getUint32(0x1a6, true);
  const tv = new DataView(table.buffer, table.byteOffset, table.byteLength);

  // Clx: спершу необов'язкові Prc (0x01), далі Pcdt (0x02) з PlcPcd.
  let at = fcClx;
  while (at < fcClx + lcbClx && table[at] === 0x01) at += 3 + tv.getUint16(at + 1, true);
  if (table[at] !== 0x02) throw new Error("Пошкоджена таблиця шматків Word");
  const lcb = tv.getUint32(at + 1, true);
  const plc = at + 5;
  const n = (lcb - 4) / 12;
  const cp1252 = new TextDecoder("windows-1252");
  const utf16 = new TextDecoder("utf-16le");
  let text = "";
  for (let i = 0; i < n && text.length < ccpText; i++) {
    const cpStart = tv.getUint32(plc + i * 4, true);
    const cpEnd = tv.getUint32(plc + (i + 1) * 4, true);
    const fcRaw = tv.getUint32(plc + (n + 1) * 4 + i * 8 + 2, true);
    const compressed = (fcRaw & 0x40000000) !== 0;
    const fc = fcRaw & 0x3fffffff;
    const len = cpEnd - cpStart;
    text += compressed ? cp1252.decode(word.subarray(fc / 2, fc / 2 + len)) : utf16.decode(word.subarray(fc, fc + 2 * len));
  }
  text = text.slice(0, ccpText);

  // Поля: \x13 інструкція \x14 результат \x15 — інструкцію викидаємо, результат лишаємо.
  let out = "";
  const stack: boolean[] = [];
  for (const ch of text) {
    if (ch === "\x13") stack.push(true);
    else if (ch === "\x14") stack[stack.length - 1] = false;
    else if (ch === "\x15") stack.pop();
    else if (!stack.at(-1)) out += ch;
  }
  out = out
    .replace(/[\x07\x0c\r]/g, "\n")
    .replace(/[\x0b\xa0]/g, " ")
    .replace(/\x1e/g, "-")
    .replace(/[\x00-\x08\x0e-\x1f]/g, "");
  return blocksToSlides(guessHeadings(out.split("\n")));
}
