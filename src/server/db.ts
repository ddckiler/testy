import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

import { PrismaClient } from "@/generated/prisma/client";

import { dbFile } from "./paths";

export type Db = PrismaClient;

/**
 * Клієнт бази для файлу. busy_timeout 5 с: у файл пишуть три процеси
 * (вчитель, учень, worker), і SQLite на час запису ставить блокування.
 * synchronous=FULL — бо світло в школі зникає: підтверджений запис має
 * пережити вимкнення.
 */
export async function openDb(file: string): Promise<Db> {
  const db = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: file, timeout: 5000 }) });
  await db.$executeRawUnsafe("PRAGMA synchronous = FULL");
  await db.$executeRawUnsafe("PRAGMA foreign_keys = ON");
  return db;
}

let shared: Promise<Db> | undefined;

/** Один клієнт на процес. */
export function getDb(): Promise<Db> {
  shared ??= openDb(dbFile());
  return shared;
}
