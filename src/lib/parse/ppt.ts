import { readCfb } from "./cfb";
import type { ParsedSlide } from "./types";

/**
 * Старий PowerPoint 97–2003 (.ppt, .pps, .pot) → слайди. Специфікація — [MS-PPT].
 * Текст заповнювачів (заголовок, основний текст) лежить у списку слайдів документа
 * (SlideListWithText) у порядку показу, а текст звичайних написів — у самому слайді,
 * куди веде каталог об'єктів (PersistDirectory).
 */
const T = {
  document: 0x03e8,
  slide: 0x03ee,
  slideListWithText: 0x0ff0,
  slidePersist: 0x03f3,
  textHeader: 0x0f9f,
  textChars: 0x0fa0,
  textBytes: 0x0fa8,
  persistDirectory: 0x1772,
  showInfo: 0x03f9,
  clientTextbox: 0xf00d,
} as const;
/** Типи тексту, що є заголовком: Title і CenterTitle. */
const TITLE_TYPES = new Set([0, 6]);
/** Нотатки (2) і текст макета не беремо. */
const NOTES_TYPE = 2;

type Rec = { type: number; instance: number; container: boolean; start: number; end: number };

function records(view: DataView, from: number, to: number): Rec[] {
  const out: Rec[] = [];
  for (let at = from; at + 8 <= to; ) {
    const verInst = view.getUint16(at, true);
    const len = view.getUint32(at + 4, true);
    const end = Math.min(to, at + 8 + len);
    out.push({ type: view.getUint16(at + 2, true), instance: verInst >> 4, container: (verInst & 0xf) === 0xf, start: at + 8, end });
    at = end;
  }
  return out;
}

function decodeText(data: Uint8Array, r: Rec): string {
  const bytes = data.subarray(r.start, r.end);
  const raw = r.type === T.textChars ? new TextDecoder("utf-16le").decode(bytes) : String.fromCharCode(...bytes);
  // \r — новий абзац, \v — розрив рядка, решта керівних — геть.
  return raw.replace(/\v/g, " ").replace(/[\u0000-\u0008\u000e-\u001f]/g, "").replace(/\r/g, "\n");
}

type Piece = { kind: "title" | "body" | "notes"; text: string };

/** Текстові атоми підряд: заголовок типу (TextHeader), далі його текст. */
function texts(data: Uint8Array, view: DataView, list: Rec[], into: Piece[]) {
  let kind: Piece["kind"] = "body";
  for (const r of list) {
    if (r.type === T.textHeader && r.end - r.start >= 4) {
      const t = view.getUint32(r.start, true);
      kind = TITLE_TYPES.has(t) ? "title" : t === NOTES_TYPE ? "notes" : "body";
    } else if (r.type === T.textChars || r.type === T.textBytes) into.push({ kind, text: decodeText(data, r) });
    else if (r.container) texts(data, view, records(view, r.start, r.end), into);
  }
}

export function parsePpt(file: Uint8Array): ParsedSlide[] {
  const data = readCfb(file).get("PowerPoint Document");
  if (!data) throw new Error("У файлі немає потоку PowerPoint Document");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const top = records(view, 0, data.length);

  // Каталог об'єктів: persistId → зсув запису в потоці (останній запис перекриває попередні збереження).
  const persist = new Map<number, number>();
  for (const r of top.filter((x) => x.type === T.persistDirectory))
    for (let at = r.start; at + 4 <= r.end; ) {
      const head = view.getUint32(at, true);
      const id = head & 0xfffff;
      const count = head >>> 20;
      at += 4;
      for (let i = 0; i < count && at + 4 <= r.end; i++, at += 4) persist.set(id + i, view.getUint32(at, true));
    }

  const doc = top.filter((r) => r.type === T.document).at(-1);
  if (!doc) throw new Error("У файлі немає документа PowerPoint");
  const list = records(view, doc.start, doc.end).find((r) => r.type === T.slideListWithText && r.instance === 0);
  if (!list) return [];

  // Слайди по черзі: SlidePersistAtom відкриває слайд, далі — текст його заповнювачів.
  const slides: { persistId: number; pieces: Piece[] }[] = [];
  let run: Rec[] = [];
  const flush = () => {
    if (slides.length) texts(data, view, run, slides[slides.length - 1].pieces);
    run = [];
  };
  for (const r of records(view, list.start, list.end)) {
    if (r.type === T.slidePersist) {
      flush();
      slides.push({ persistId: view.getUint32(r.start, true), pieces: [] });
    } else run.push(r);
  }
  flush();

  return slides.map((s, i) => {
    let hidden = false;
    const offset = persist.get(s.persistId);
    if (offset !== undefined && offset + 8 <= data.length) {
      const [slide] = records(view, offset, Math.min(data.length, offset + 8 + view.getUint32(offset + 4, true)));
      if (slide?.type === T.slide) {
        const inner = records(view, slide.start, slide.end);
        const info = inner.find((r) => r.type === T.showInfo);
        if (info && info.end - info.start >= 12) hidden = (view.getUint16(info.start + 10, true) & 0x4) !== 0;
        // Звичайні написи (не заповнювачі) — у малюнку слайда, у ClientTextbox.
        const boxes: Rec[] = [];
        const walk = (list: Rec[]) => {
          for (const r of list) {
            if (r.type === T.clientTextbox) boxes.push(...records(view, r.start, r.end));
            else if (r.container) walk(records(view, r.start, r.end));
          }
        };
        walk(inner);
        texts(data, view, boxes, s.pieces);
      }
    }
    const lines = (kind: Piece["kind"]) =>
      s.pieces
        .filter((p) => p.kind === kind)
        .flatMap((p) => p.text.split("\n"))
        .map((l) => l.replace(/\s+/g, " ").trim())
        .filter(Boolean);
    const placeholder = lines("title").join(" ");
    const body = lines("body");
    // Без заголовка-заповнювача (лише написи) — заголовок перший рядок, як у PPTX.
    return { n: i + 1, title: placeholder || body[0] || "", text: [placeholder, ...body].filter(Boolean).join("\n"), notes: lines("notes").join("\n"), images: 0, hidden };
  });
}
