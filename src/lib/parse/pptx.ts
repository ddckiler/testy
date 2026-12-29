import { strFromU8, type Unzipped } from "fflate";

import type { ParsedSlide } from "./types";
import { unzipBounded } from "./unzip";

const decode = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");

// DrawingML: абзац <a:p> не вкладається сам у себе, текст лише в <a:t>.
const PARAGRAPH = /<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/g;
const RUN = /<a:t>([\s\S]*?)<\/a:t>|<a:br\b[^>]*\/>/g;

function paragraphText(xml: string): string {
  let out = "";
  for (const m of xml.matchAll(RUN)) out += m[1] !== undefined ? decode(m[1]) : " ";
  return out.replace(/\s+/g, " ").trim();
}

const paragraphs = (xml: string) => [...xml.matchAll(PARAGRAPH)].map((m) => paragraphText(m[1])).filter(Boolean);

/** Таблиці стають рядками «клітинка | клітинка», решта тексту — без них. */
function splitTables(xml: string): { rows: string[]; rest: string } {
  const rows: string[] = [];
  const rest = xml.replace(/<a:tbl>[\s\S]*?<\/a:tbl>/g, (tbl) => {
    for (const row of tbl.matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g)) {
      const cells = [...row[1].matchAll(/<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g)].map((c) => paragraphs(c[1]).join(" "));
      if (cells.some(Boolean)) rows.push(cells.join(" | "));
    }
    return "";
  });
  return { rows, rest };
}

const PLACEHOLDER_TITLE = /<p:ph\b[^>]*type="(?:title|ctrTitle)"/;

function slideTitle(xml: string): string {
  for (const sp of xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)) if (PLACEHOLDER_TITLE.test(sp[1])) return paragraphs(sp[1]).join(" ");
  return "";
}

function notesText(xml: string): string {
  for (const sp of xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)) if (/<p:ph\b[^>]*type="body"/.test(sp[1])) return paragraphs(sp[1]).join("\n");
  return paragraphs(xml).filter((p) => !/^\d+$/.test(p)).join("\n");
}

function rels(files: Unzipped, path: string): Map<string, { target: string; type: string }> {
  const xml = files[path] ? strFromU8(files[path]) : "";
  const out = new Map<string, { target: string; type: string }>();
  for (const m of xml.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const attr = (name: string) => m[1].match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? "";
    out.set(attr("Id"), { target: attr("Target"), type: attr("Type") });
  }
  return out;
}

/** Шлях Target відносно теки файлу, де лежить .rels. */
function resolve(baseDir: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = baseDir.split("/").filter(Boolean);
  for (const seg of target.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg !== ".") parts.push(seg);
  }
  return parts.join("/");
}

/** PPTX → слайди в порядку показу (`presentation.xml`, а не за назвами файлів). */
export function parsePptx(data: Uint8Array): ParsedSlide[] {
  const files = unzipBounded(data);
  const presentation = files["ppt/presentation.xml"];
  if (!presentation) throw new Error("У файлі немає ppt/presentation.xml");
  const presRels = rels(files, "ppt/_rels/presentation.xml.rels");
  const order = [...strFromU8(presentation).matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map((m) => m[1]);

  return order.flatMap((rid, i) => {
    const rel = presRels.get(rid);
    if (!rel) return [];
    const path = resolve("ppt", rel.target);
    if (!files[path]) return [];
    const xml = strFromU8(files[path]);
    const { rows, rest } = splitTables(xml);
    const lines = [...paragraphs(rest), ...rows];
    const dir = path.slice(0, path.lastIndexOf("/"));
    const slideRels = rels(files, `${dir}/_rels/${path.slice(dir.length + 1)}.rels`);
    const notesRel = [...slideRels.values()].find((r) => r.type.endsWith("/notesSlide"));
    const notesPath = notesRel ? resolve(dir, notesRel.target) : "";
    return [
      {
        n: i + 1,
        title: slideTitle(xml) || lines[0] || "",
        text: lines.join("\n"),
        notes: notesPath && files[notesPath] ? notesText(strFromU8(files[notesPath])) : "",
        images: (xml.match(/<p:pic>/g) ?? []).length,
        hidden: /<p:sld\b[^>]*\bshow="0"/.test(xml),
      },
    ];
  });
}

const IMAGE_EXT = /\.(png|jpe?g|bmp|webp|gif)$/i;

/** Картинки кожного слайда (у порядку показу), лише ті, що вміє прочитати OCR. */
export function pptxSlideImages(data: Uint8Array): Map<number, Uint8Array[]> {
  const files = unzipBounded(data);
  const presRels = rels(files, "ppt/_rels/presentation.xml.rels");
  const order = [...strFromU8(files["ppt/presentation.xml"]).matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map((m) => m[1]);
  const out = new Map<number, Uint8Array[]>();
  order.forEach((rid, i) => {
    const rel = presRels.get(rid);
    if (!rel) return;
    const path = resolve("ppt", rel.target);
    if (!files[path]) return;
    const dir = path.slice(0, path.lastIndexOf("/"));
    const slideRels = rels(files, `${dir}/_rels/${path.slice(dir.length + 1)}.rels`);
    const images = [...strFromU8(files[path]).matchAll(/<a:blip\b[^>]*r:embed="([^"]+)"/g)]
      .map((m) => slideRels.get(m[1]))
      .filter((r): r is { target: string; type: string } => !!r && IMAGE_EXT.test(r.target))
      .map((r) => files[resolve(dir, r.target)])
      .filter(Boolean);
    if (images.length) out.set(i + 1, images);
  });
  return out;
}
