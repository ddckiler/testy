import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { filesDir } from "./paths";

/** Файл презентації кладемо під його sha256: той самий файл двічі — один запис на диску. */
export function storeFile(data: Uint8Array, dir = filesDir()): string {
  const hash = createHash("sha256").update(data).digest("hex");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, hash);
  if (!existsSync(path)) writeFileSync(path, data);
  return hash;
}

export function readStoredFile(hash: string, dir = filesDir()): Uint8Array {
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error("Неправильний ідентифікатор файлу");
  return new Uint8Array(readFileSync(join(dir, hash)));
}
