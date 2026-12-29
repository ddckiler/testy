import { readFileSync, rmSync } from "node:fs";

import { requireTeacher } from "@/server/auth";
import { snapshot } from "@/server/backup";
import { getDb } from "@/server/db";

/** Копія бази на флешку: цілісний файл, який відновлюється на будь-якому комп'ютері з програмою. */
export async function GET() {
  await requireTeacher();
  const file = await snapshot(await getDb(), "download");
  const data = readFileSync(file);
  rmSync(file);
  const name = `Тести — копія ${new Date().toISOString().slice(0, 10)}.db`;
  return new Response(new Uint8Array(data), {
    headers: { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="testy-backup.db"; filename*=UTF-8''${encodeURIComponent(name)}` },
  });
}
