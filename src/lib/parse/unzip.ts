import { unzipSync, type UnzipFileInfo, type Unzipped } from "fflate";

const MB = 1024 * 1024;
export const UNZIP_LIMITS = { entry: 100 * MB, total: 300 * MB, count: 20_000 };

/**
 * Розпакувати архів презентації чи документа з межами: малий файл не має розгортатися в гігабайти.
 * Рахуємо більший з двох розмірів каталогу: стиснуте fflate розпаковує за originalSize, а нестиснуте копіює за size.
 */
export function unzipBounded(data: Uint8Array, filter: (f: UnzipFileInfo) => boolean = () => true, limits = UNZIP_LIMITS): Unzipped {
  let count = 0, total = 0;
  return unzipSync(data, {
    filter: (f) => {
      if (++count > limits.count) throw new Error("В архіві забагато файлів");
      if (!filter(f)) return false;
      const size = Math.max(f.size, f.originalSize);
      total += size;
      if (size > limits.entry || total > limits.total) throw new Error("Архів завеликий після розпакування");
      return true;
    },
  });
}

/** Назви файлів в архіві без розпакування і вміст `mimetype` (ODF), якщо він короткий. */
export function zipListing(data: Uint8Array): { names: string[]; mimetype: Uint8Array | undefined } {
  const names: string[] = [];
  const files = unzipBounded(data, (f) => {
    names.push(f.name);
    return f.name === "mimetype" && Math.max(f.size, f.originalSize) <= 1024;
  });
  return { names, mimetype: files.mimetype };
}
