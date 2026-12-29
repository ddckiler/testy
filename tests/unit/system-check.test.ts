import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, describe, expect, test } from "vitest";

import { answerSeconds, approx, bankMinutes, classMinutes, REFERENCE } from "@/lib/system/estimate";
import { supportBundle } from "@/server/support";
import { lastSystemCheck, runSystemCheck } from "@/server/system-check";

const saved = process.env.TESTY_DATA_DIR;
afterEach(() => {
  process.env.TESTY_DATA_DIR = saved;
});

const ref = { tokensPerSec: REFERENCE.tokensPerSec };

describe("system estimate", () => {
  test("on the Mac where it was measured: a 10 + 1 test takes ~19 min, a written answer ~9 s", () => {
    expect(bankMinutes(ref, 10, 1)).toBeCloseTo(19, 5);
    expect(answerSeconds(ref)).toBeCloseTo(9, 5);
    expect(classMinutes(ref, 30, 1)).toBeCloseTo(4.5, 5);
  });

  test("a computer twice as fast takes half the time; a bigger test takes longer", () => {
    expect(bankMinutes({ tokensPerSec: REFERENCE.tokensPerSec * 2 }, 10, 1)).toBeCloseTo(9.5, 5);
    expect(bankMinutes(ref, 20, 2)).toBeGreaterThan(bankMinutes(ref, 10, 1));
    expect(bankMinutes({ tokensPerSec: 0 }, 10, 1)).toBeLessThan(Infinity);
  });

  test("times read like a person would say them", () => {
    expect(approx(0.3)).toBe("≈ 20 с");
    expect(approx(0.01)).toBe("≈ 5 с");
    expect(approx(7.4)).toBe("≈ 7 хв");
    expect(approx(70)).toBe("≈ 1 год 10 хв");
    expect(approx(120)).toBe("≈ 2 год");
  });
});

describe("system check", () => {
  test("one trial request: speed from llama-server, computer info, saved for settings and logs", async () => {
    const dir = mkdtempSync(join(tmpdir(), "testy-check-"));
    process.env.TESTY_DATA_DIR = dir;
    writeFileSync(join(dir, "desktop.json"), JSON.stringify({ backend: "vulkan" }));
    let sent: { url: string; body: { n_predict: number; cache_prompt: boolean } } | null = null;
    const fake = (async (url: string, init: RequestInit) => {
      sent = { url, body: JSON.parse(String(init.body)) };
      return new Response(JSON.stringify({ content: "…", timings: { predicted_per_second: 51.234, prompt_per_second: 812.6 } }));
    }) as unknown as typeof fetch;

    expect(lastSystemCheck()).toBeNull();
    const check = await runSystemCheck(fake, new Date("2026-10-24T18:00:00Z"));
    expect(sent!.url).toMatch(/\/completion$/);
    expect(sent!.body.cache_prompt).toBe(false);
    expect(check).toMatchObject({ at: "2026-10-24T18:00:00.000Z", tokensPerSec: 51.2, promptPerSec: 813, backend: "vulkan" });
    expect(check.cores).toBeGreaterThan(0);
    expect(lastSystemCheck()).toEqual(check);

    const info = strFromU8(unzipSync(supportBundle())["info.txt"]);
    expect(info).toContain("Оцінка системи: ШІ 51.2 токенів/с (vulkan, 2026-10-24)");
  });

  test("the AI is not ready — no result, nothing saved", async () => {
    process.env.TESTY_DATA_DIR = mkdtempSync(join(tmpdir(), "testy-check-"));
    const down = (async () => new Response("Loading model", { status: 503 })) as unknown as typeof fetch;
    await expect(runSystemCheck(down)).rejects.toThrow("503");
    const silent = (async () => new Response(JSON.stringify({ content: "" }))) as unknown as typeof fetch;
    await expect(runSystemCheck(silent)).rejects.toThrow("швидкість");
    expect(lastSystemCheck()).toBeNull();
    expect(strFromU8(unzipSync(supportBundle())["info.txt"])).toContain("Оцінка системи: ще не було");
  });
});
