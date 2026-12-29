import { strFromU8, unzipSync } from "fflate";

import { isCfb, readCfb } from "./cfb";
import { looksLikeText } from "./text";
import type { PresentationFormat } from "./types";

const startsWith = (data: Uint8Array, bytes: number[], at = 0) => bytes.every((b, i) => data[at + i] === b);

/** Формат за вмістом файлу, а не за розширенням. */
export function detectFormat(data: Uint8Array): PresentationFormat | "xlsx" | "xls" | "ods" | "rtf" | null {
  const head = String.fromCharCode(...data.slice(0, 8));
  if (head.startsWith("%PDF")) return "pdf";
  if (head.startsWith("{\\rtf")) return "rtf";
  if (startsWith(data, [0xff, 0xd8, 0xff]) || startsWith(data, [0x89, 0x50, 0x4e, 0x47]) || (head.startsWith("BM") && startsWith(data, [0, 0, 0, 0], 6)) || /^GIF8[79]a/.test(head) || (head.startsWith("RIFF") && String.fromCharCode(...data.slice(8, 12)) === "WEBP")) return "image";
  if (isCfb(data)) {
    let names: string[];
    try {
      names = [...readCfb(data).keys()];
    } catch {
      return null;
    }
    if (names.includes("PowerPoint Document")) return "ppt";
    if (names.includes("WordDocument")) return "doc";
    if (names.includes("Workbook") || names.includes("Book")) return "xls";
    return null;
  }
  // Архів — за повним підписом: текст теж може починатися з «PK» чи «BM».
  if (startsWith(data, [0x50, 0x4b, 0x03, 0x04])) {
    let files: Record<string, Uint8Array>;
    try {
      files = unzipSync(data, { filter: (f) => f.name === "mimetype" || f.name.endsWith(".xml") || f.name.endsWith(".iwa") });
    } catch {
      return null;
    }
    const names = Object.keys(files);
    // .pptx, .ppsx, .pptm, .potx — усе це ppt/presentation.xml.
    if (names.includes("ppt/presentation.xml")) return "pptx";
    if (names.includes("word/document.xml")) return "docx";
    if (names.includes("xl/workbook.xml")) return "xlsx";
    if (names.some((n) => n.startsWith("Index/") && n.endsWith(".iwa"))) return "key";
    if (names.includes("content.xml") && files.mimetype) {
      const mime = strFromU8(files.mimetype);
      if (mime.includes("opendocument.presentation")) return "odp";
      if (mime.includes("opendocument.text")) return "odt";
      if (mime.includes("opendocument.spreadsheet")) return "ods";
    }
    return null;
  }
  return looksLikeText(data) ? "txt" : null;
}
