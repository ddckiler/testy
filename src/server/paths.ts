import { homedir } from "node:os";
import { join } from "node:path";

/** Тека даних програми: база, файли презентацій, копії. `TESTY_DATA_DIR` — для розробки й тестів. */
export function dataDir(): string {
  if (process.env.TESTY_DATA_DIR) return process.env.TESTY_DATA_DIR;
  if (process.platform === "win32") return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Testy");
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "Testy");
  return join(homedir(), ".local", "share", "testy");
}

export const dbFile = (): string => join(dataDir(), "testy.db");
export const filesDir = (): string => join(dataDir(), "files");
export const backupsDir = (): string => join(dataDir(), "backups");
