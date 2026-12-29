/**
 * Що можна завантажити — для перевірки при завантаженні, підказок і вибору файлу.
 * Окремо від розбору: дії вчителя не мають тягнути за собою pdf.js.
 */
export const READABLE = ["pptx", "ppt", "pdf", "odp", "docx", "doc", "odt", "txt", "image"] as const;
export const isReadable = (f: string | null): f is (typeof READABLE)[number] => !!f && (READABLE as readonly string[]).includes(f);

export const FORMATS_HINT = "Підходять PowerPoint (.pptx, .ppt, .pps), PDF, Word (.docx, .doc), LibreOffice (.odp, .odt), текст (.txt) і картинки (JPG, PNG).";

export const ACCEPT = [".pptx", ".ppt", ".pps", ".ppsx", ".pptm", ".pot", ".potx", ".pdf", ".odp", ".docx", ".doc", ".odt", ".txt", ".jpg", ".jpeg", ".png", ".bmp", ".webp", ".key"].join(",");
