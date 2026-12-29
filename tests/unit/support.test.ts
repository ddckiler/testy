import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, expect, test } from "vitest";

import { BRAND } from "@/lib/brand";
import { APP_VERSION, supportBundle } from "@/server/support";

const saved = process.env.TESTY_DATA_DIR;
afterEach(() => {
  process.env.TESTY_DATA_DIR = saved;
});

test("logs for Dmytro: process logs and computer info, never the database", () => {
  const dir = mkdtempSync(join(tmpdir(), "testy-support-"));
  process.env.TESTY_DATA_DIR = dir;
  mkdirSync(join(dir, "logs"));
  writeFileSync(join(dir, "logs", "llm.log"), "ggml_vulkan: Found 1 Vulkan devices\n");
  writeFileSync(join(dir, "logs", "teacher.log"), "ready\n");
  writeFileSync(join(dir, "testy.db"), "SQLite format 3 — учні й PIN-и");
  writeFileSync(join(dir, "desktop.json"), JSON.stringify({ backend: "vulkan", llmKey: "secret" }));
  const zip = unzipSync(supportBundle(new Date("2026-10-19T10:00:00Z")));
  expect(Object.keys(zip).sort()).toEqual(["info.txt", "logs/llm.log", "logs/teacher.log"]);
  const info = strFromU8(zip["info.txt"]);
  expect(info).toContain(`${BRAND} ${APP_VERSION}`);
  expect(info).toContain("ШІ працює на: vulkan");
  expect(info).not.toContain("secret");
  expect(strFromU8(zip["logs/llm.log"])).toContain("Vulkan");
});
