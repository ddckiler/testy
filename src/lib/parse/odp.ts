import { strFromU8 } from "fflate";

import type { ParsedSlide } from "./types";
import { unzipBounded } from "./unzip";

const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");

/** Текст абзацу ODF: усе між тегами, <text:line-break/> і <text:tab/> — пробіл. */
export const paragraphText = (xml: string) =>
  decode(xml.replace(/<text:(line-break|tab|s)\b[^>]*\/>/g, " ").replace(/<[^>]+>/g, ""))
    .replace(/\s+/g, " ")
    .trim();

const paragraphs = (xml: string) => [...xml.matchAll(/<text:(?:p|h)\b[^>]*>([\s\S]*?)<\/text:(?:p|h)>|<text:(?:p|h)\b[^>]*\/>/g)].map((m) => paragraphText(m[1] ?? "")).filter(Boolean);

/** ODP (LibreOffice Impress) → слайди: <draw:page> по черзі, нотатки — з <presentation:notes>. */
export function parseOdp(data: Uint8Array): ParsedSlide[] {
  const files = unzipBounded(data, (f) => f.name === "content.xml");
  if (!files["content.xml"]) throw new Error("У файлі немає content.xml");
  const xml = strFromU8(files["content.xml"]);
  return [...xml.matchAll(/<draw:page\b([^>]*)>([\s\S]*?)<\/draw:page>/g)].map((m, i) => {
    const body = m[2];
    const notesXml = body.match(/<presentation:notes\b[\s\S]*?<\/presentation:notes>/)?.[0] ?? "";
    const main = body.replace(notesXml, "");
    const lines = paragraphs(main);
    const titleFrame = main.match(/<draw:frame\b[^>]*presentation:class="title"[^>]*>([\s\S]*?)<\/draw:frame>/);
    return {
      n: i + 1,
      title: (titleFrame ? paragraphs(titleFrame[1]).join(" ") : "") || lines[0] || "",
      text: lines.join("\n"),
      notes: paragraphs(notesXml).join("\n"),
      images: (main.match(/<draw:image\b/g) ?? []).length,
      hidden: false,
    };
  });
}
