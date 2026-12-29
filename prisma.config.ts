import { defineConfig } from "prisma/config";

// Лише для `prisma migrate dev` під час розробки: SQL міграцій потім
// застосовує наш мігратор (src/server/migrate.ts) на ноутбуці вчителя.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DATABASE_URL ?? "file:./data/prisma-dev.db" },
});
