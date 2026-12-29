import { describe, expect, test } from "vitest";

import { CIPHER, cipherOf, countAt, countMs, decryptFrame, decryptMs, easeOut, hashOf, seeded } from "@/lib/fx";

const TITLE = "ШІ прокладає маршрут";

describe("text that decrypts itself", () => {
  test("at the start every letter is cipher, spaces and punctuation stay in place", () => {
    const frame = decryptFrame("Готово — вибиваємо жетон!", 0, seeded(1));
    expect(Array.from(frame)).toHaveLength(Array.from("Готово — вибиваємо жетон!").length);
    expect(frame).toMatch(/^\S{6} — \S{9} \S{5}!$/);
    for (const ch of frame.replace(/[ —!]/g, "")) expect(CIPHER).toContain(ch);
  });

  test("letters open from left to right and the end is the real text", () => {
    const half = decryptFrame(TITLE, 0.5, seeded(2));
    expect(half.slice(0, 10)).toBe(TITLE.slice(0, 10));
    expect(decryptFrame(TITLE, 1, seeded(3))).toBe(TITLE);
    expect(decryptFrame(TITLE, 7, seeded(3))).toBe(TITLE);
  });

  test("the first frame is the same on the server and in the browser", () => {
    expect(cipherOf(TITLE)).toBe(cipherOf(TITLE));
    expect(hashOf(TITLE)).not.toBe(hashOf("Чекаємо на старт"));
    const a = seeded(42), b = seeded(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  test("short titles decrypt fast, long ones are capped", () => {
    expect(decryptMs("ТЕСТИ")).toBeLessThan(decryptMs(TITLE));
    expect(decryptMs("Х".repeat(500))).toBe(1400);
  });
});

describe("counters", () => {
  test("a counter runs from the old number to the new one and slows down at the end", () => {
    expect(countAt(0, 30, 0)).toBe(0);
    expect(countAt(0, 30, 1)).toBe(30);
    expect(countAt(0, 30, 0.5)).toBeGreaterThan(15);
    expect(countAt(12, 3, 1)).toBe(3);
    const steps = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => countAt(0, 30, t));
    expect(steps).toEqual([...steps].sort((x, y) => x - y));
    expect(easeOut(-1)).toBe(0);
    expect(easeOut(2)).toBe(1);
  });

  test("a small change is quick, a big one takes under a second", () => {
    expect(countMs(2, 3)).toBe(290);
    expect(countMs(0, 500)).toBe(900);
  });
});
