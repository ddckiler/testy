import { detectFormat } from "./detect";
import { parseDoc, parseDocx, parseOdt, parseTxt } from "./document";
import { parseOdp } from "./odp";
import { parsePdf } from "./pdf";
import { parsePpt } from "./ppt";
import { parsePptx } from "./pptx";
import { UnsupportedFormatError, type ParsedSlide, type PresentationFormat } from "./types";

export { detectFormat } from "./detect";
export { isDocumentFormat, UnsupportedFormatError, type ParsedSlide, type PresentationFormat } from "./types";

const LABEL: Record<string, string> = { xlsx: "Excel", xls: "Excel", ods: "таблиця LibreOffice", rtf: "RTF", key: "Keynote" };

export async function parsePresentation(data: Uint8Array): Promise<{ format: PresentationFormat; slides: ParsedSlide[] }> {
  const format = detectFormat(data);
  if (format === "pptx") return { format, slides: parsePptx(data) };
  if (format === "ppt") return { format, slides: parsePpt(data) };
  if (format === "pdf") return { format, slides: await parsePdf(data) };
  if (format === "odp") return { format, slides: parseOdp(data) };
  if (format === "docx") return { format, slides: parseDocx(data) };
  if (format === "doc") return { format, slides: parseDoc(data) };
  if (format === "odt") return { format, slides: parseOdt(data) };
  if (format === "txt") return { format, slides: parseTxt(data) };
  // Картинка — один «слайд», текст з неї розпізнає worker (OCR).
  if (format === "image") return { format, slides: [{ n: 1, title: "", text: "", notes: "", images: 1, hidden: false }] };
  throw new UnsupportedFormatError(format ? (LABEL[format] ?? format) : null);
}
