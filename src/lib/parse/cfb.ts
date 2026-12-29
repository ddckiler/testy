/**
 * Контейнер старих файлів Office (Compound File Binary, «OLE2»): .ppt, .pps, .doc. Усередині —
 * потоки за назвами («PowerPoint Document», «WordDocument», «1Table»…). Читаємо лише потоки,
 * писати не треба. Специфікація — [MS-CFB].
 */
const END = 0xfffffffe;
const FREE = 0xffffffff;
const BROKEN = "Пошкоджений файл Office 97–2003";

export function isCfb(data: Uint8Array): boolean {
  return data.length >= 512 && data[0] === 0xd0 && data[1] === 0xcf && data[2] === 0x11 && data[3] === 0xe0;
}

/** Лише назви потоків — щоб упізнати формат, вміст не читаємо. */
export const cfbNames = (data: Uint8Array): string[] => openCfb(data).names;

export const readCfb = (data: Uint8Array): Map<string, Uint8Array> => openCfb(data).read();

function openCfb(data: Uint8Array): { names: string[]; read: () => Map<string, Uint8Array> } {
  if (!isCfb(data)) throw new Error("Це не файл Office 97–2003");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u32 = (at: number) => view.getUint32(at, true);
  const sectorShift = view.getUint16(0x1e, true);
  if ((sectorShift !== 9 && sectorShift !== 12) || view.getUint16(0x20, true) !== 6) throw new Error(BROKEN);
  const sectorSize = 1 << sectorShift;
  const miniSize = 64;
  // Розміри й ланцюжки пише сам файл: разом вони не можуть перевищити його довжину, інакше малий файл з'їв би всю пам'ять.
  const maxSectors = Math.ceil(data.length / sectorSize);
  const cutoff = u32(0x38);
  // Сектор n починається одразу після заголовка, який займає один сектор.
  const at = (n: number) => (n + 1) * sectorSize;

  // Таблиця розміщення (FAT): номери її секторів — у заголовку (109) і в ланцюжку DIFAT.
  const fatSectors: number[] = [];
  const seen = new Set<number>();
  // Межа — ще під час збирання: повторів і зайвих секторів у справжньому файлі немає.
  const addFat = (s: number) => {
    if (s === FREE || s === END) return;
    if (seen.has(s) || fatSectors.length >= maxSectors) throw new Error(BROKEN);
    seen.add(s);
    fatSectors.push(s);
  };
  for (let i = 0; i < 109; i++) {
    addFat(u32(0x4c + i * 4));
  }
  for (let dif = u32(0x44), guard = 0; dif !== END && dif !== FREE && guard <= maxSectors; guard++) {
    const per = sectorSize / 4 - 1;
    for (let i = 0; i < per; i++) {
      addFat(u32(at(dif) + i * 4));
    }
    dif = u32(at(dif) + per * 4);
  }
  const fat: number[] = [];
  for (const s of fatSectors) for (let i = 0; i < sectorSize / 4 && at(s) + i * 4 + 4 <= data.length; i++) fat.push(u32(at(s) + i * 4));

  const chain = (start: number, next: (n: number) => number, max = maxSectors, need = Infinity) => {
    const out: number[] = [];
    for (let s = start; s !== END && s !== FREE && out.length < need; ) {
      if (out.length >= max) throw new Error(BROKEN);
      out.push(s);
      s = next(s);
      if (s === undefined) break;
    }
    return out;
  };
  const readChain = (start: number, size: number) => {
    if (size > data.length) throw new Error(BROKEN);
    const out = new Uint8Array(size);
    let pos = 0;
    // Ланцюжок — не довший за заявлений розмір: інакше тисячі порожніх потоків ходили б по всьому файлу.
    for (const s of chain(start, (n) => fat[n], maxSectors, Math.ceil(size / sectorSize))) {
      const take = Math.min(sectorSize, size - pos, data.length - at(s));
      if (take <= 0) break;
      out.set(data.subarray(at(s), at(s) + take), pos);
      pos += take;
    }
    return out.subarray(0, pos);
  };

  // Каталог: записи по 128 байт — назва, тип, перший сектор, розмір.
  const dirSectors = chain(u32(0x30), (n) => fat[n]);
  const entries: { name: string; type: number; start: number; size: number }[] = [];
  for (const s of dirSectors)
    for (let off = at(s); off + 128 <= at(s) + sectorSize && off + 128 <= data.length; off += 128) {
      const nameLen = view.getUint16(off + 0x40, true);
      const name = new TextDecoder("utf-16le").decode(data.subarray(off, off + Math.max(0, nameLen - 2)));
      entries.push({ name, type: data[off + 0x42], start: u32(off + 0x74), size: u32(off + 0x78) });
    }
  const root = entries[0];
  if (!root || root.type !== 5) throw new Error(BROKEN);

  // Малі потоки (менші за cutoff) лежать у «міні-потоці» кореня, своя таблиця — MiniFAT.
  const read = () => {
    const miniStream = readChain(root.start, root.size);
    const miniFatRaw = readChain(u32(0x3c), u32(0x40) * sectorSize);
    const miniFat: number[] = [];
    for (let i = 0; i + 4 <= miniFatRaw.length; i += 4) miniFat.push(miniFatRaw[i] | (miniFatRaw[i + 1] << 8) | (miniFatRaw[i + 2] << 16) | (miniFatRaw[i + 3] * 2 ** 24));
    const readMini = (start: number, size: number) => {
      if (size > miniStream.length) throw new Error(BROKEN);
      const out = new Uint8Array(size);
      let pos = 0;
      for (const s of chain(start, (n) => miniFat[n], miniFat.length, Math.ceil(size / miniSize))) {
        const take = Math.min(miniSize, size - pos);
        if (take <= 0) break;
        out.set(miniStream.subarray(s * miniSize, s * miniSize + take), pos);
        pos += take;
      }
      return out.subarray(0, pos);
    };

    const streams = new Map<string, Uint8Array>();
    let total = 0;
    for (const e of entries.slice(1))
      if (e.type === 2 && !streams.has(e.name)) {
        total += e.size;
        if (total > data.length) throw new Error(BROKEN);
        streams.set(e.name, e.size < cutoff ? readMini(e.start, e.size) : readChain(e.start, e.size));
      }
    return streams;
  };
  return { names: entries.slice(1).filter((e) => e.type === 2).map((e) => e.name), read };
}
