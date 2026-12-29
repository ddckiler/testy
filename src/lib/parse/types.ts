/** Слайд після розбору. Нумерація — як у PowerPoint: приховані слайди теж мають номер. */
export type ParsedSlide = {
  n: number;
  title: string;
  /** Абзаци слайда, кожен з нового рядка; рядки таблиць — «клітинка | клітинка». */
  text: string;
  notes: string;
  images: number;
  hidden: boolean;
};

/**
 * Що вміємо читати: презентації PowerPoint (.pptx і похідні .ppsx, .pptm, .potx;
 * старі .ppt, .pps, .pot), PDF, LibreOffice (.odp), документи Word (.docx, .doc), Writer (.odt),
 * текст (.txt) і картинки (JPG, PNG — текст розпізнаємо). Keynote — ні: його бінарний формат закритий.
 */
export type PresentationFormat = "pptx" | "ppt" | "pdf" | "odp" | "docx" | "doc" | "odt" | "txt" | "image" | "key";

/** Документи й текст діляться на частини, а не на слайди. */
export const isDocumentFormat = (f: string) => f === "docx" || f === "doc" || f === "odt" || f === "txt";

export class UnsupportedFormatError extends Error {
  constructor(public readonly detected: string | null) {
    super(
      detected === "Keynote"
        ? "Це файл Keynote. Експортуйте його в PowerPoint (.pptx) або PDF (Файл → Експортувати), тоді завантажте ще раз."
        : detected
          ? `Формат «${detected}» не підходить. Підходять PowerPoint (.pptx, .ppt), PDF, Word (.docx, .doc), LibreOffice (.odp, .odt), текст (.txt) і картинки (JPG, PNG).`
          : "Цей файл не вдалося прочитати. Підходять PowerPoint (.pptx, .ppt), PDF, Word (.docx, .doc), LibreOffice (.odp, .odt), текст (.txt) і картинки (JPG, PNG).",
    );
  }
}
