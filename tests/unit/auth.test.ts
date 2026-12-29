import { randomBytes } from "node:crypto";
import { describe, expect, test } from "vitest";

import { hashSecret, verifySecret } from "@/lib/auth/password";
import { generatePin, isTrivialPin } from "@/lib/auth/pin";
import { THROTTLE_RULES, throttleMessage, throttleState } from "@/lib/auth/throttle";
import { signPupilToken, signTeacherToken, verifyPupilToken, verifyTeacherToken } from "@/lib/auth/tokens";
import { questions } from "@/lib/plural";

describe("pin", () => {
  test("pin is 4 digits and never trivial", () => {
    for (let i = 0; i < 10_000; i++) {
      const pin = generatePin();
      expect(pin).toMatch(/^\d{4}$/);
      expect(isTrivialPin(pin)).toBe(false);
    }
  });
  test("trivial pins", () => {
    for (const p of ["0000", "7777", "1234", "6789", "4321", "3210"]) expect(isTrivialPin(p)).toBe(true);
    for (const p of ["1243", "0451", "9182"]) expect(isTrivialPin(p)).toBe(false);
  });
});

test("secret verify roundtrip", async () => {
  const h = await hashSecret("4821");
  expect(await verifySecret("4821", h)).toBe(true);
  expect(await verifySecret("4822", h)).toBe(false);
  expect(await verifySecret("4821", "garbage")).toBe(false);
});

describe("tokens", () => {
  const key = randomBytes(32);
  test("teacher token roundtrip and wrong key", async () => {
    const t = await signTeacherToken({ teacherId: "t1", epoch: 3 }, key);
    expect(await verifyTeacherToken(t, key)).toEqual({ teacherId: "t1", epoch: 3 });
    expect(await verifyTeacherToken(t, randomBytes(32))).toBeNull();
  });
  test("pupil token is not accepted as teacher token", async () => {
    const p = await signPupilToken({ attemptId: "a1", deviceId: "d1" }, key);
    expect(await verifyPupilToken(p, key)).toEqual({ attemptId: "a1", deviceId: "d1" });
    expect(await verifyTeacherToken(p, key)).toBeNull();
  });
});

describe("throttle", () => {
  const now = new Date("2026-10-18T10:00:00Z");
  const ago = (min: number) => new Date(now.getTime() - min * 60_000);
  test("throttle blocks sixth PIN in 5 minutes", () => {
    const five = [ago(0.5), ago(1), ago(2), ago(3), ago(4)];
    expect(throttleState(five.slice(0, 4), THROTTLE_RULES.PIN, now)).toEqual({ blocked: false });
    const s = throttleState(five, THROTTLE_RULES.PIN, now);
    expect(s.blocked).toBe(true);
    if (s.blocked) expect(throttleMessage(s.retryAfterMs)).toBe("Забагато невдалих спроб. Спробуй через 1 хв.");
  });
  test("old failures do not count", () => {
    expect(throttleState([ago(6), ago(7), ago(8), ago(9), ago(10)], THROTTLE_RULES.PIN, now)).toEqual({ blocked: false });
  });
});

test("plural", () => {
  expect(`5 ${questions(5)}`).toBe("5 питань");
  expect(`2 ${questions(2)}`).toBe("2 питання");
});
