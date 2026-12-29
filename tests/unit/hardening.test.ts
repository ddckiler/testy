import { strToU8, zipSync } from "fflate";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import { hashSecret } from "@/lib/auth/password";
import { detectFormat } from "@/lib/parse";
import { readCfb } from "@/lib/parse/cfb";
import { unzipBounded } from "@/lib/parse/unzip";
import { createPupilApp } from "@/pupil/routes";
import { submitAttempt } from "@/server/sessions";
import { checkTeacherPassword } from "@/server/teacher-login";

import { freshDb } from "../helpers/db";
import { seedLesson } from "../helpers/lesson";

test("parallel wrong teacher passwords cannot slip past the limit; a right one leaves no trace", async () => {
  const { db } = await freshDb();
  await db.teacher.create({ data: { name: "Вчитель", passwordHash: await hashSecret("правильний") } });
  expect(await checkTeacherPassword(db, "правильний")).toHaveProperty("teacher");
  expect(await db.authAttempt.count()).toBe(0);
  const all = await Promise.all(Array.from({ length: 12 }, () => checkTeacherPassword(db, "хибний")));
  expect(all.filter((r) => r.error === "Неправильний пароль.").length).toBeLessThanOrEqual(5);
  expect((await checkTeacherPassword(db, "правильний")).error).toMatch(/Забагато/);
});

test("an answer whose body arrives after the test was handed in is refused", async () => {
  const l = await seedLesson();
  const app = createPupilApp({ db: l.db, key: l.key });
  const headers = { "content-type": "application/json" };
  const res = await app.request("/api/join", { method: "POST", headers, body: JSON.stringify({ sessionId: l.session.id, pupilId: l.pupils[0].id, pin: l.pins[0], deviceId: "phone-slow-1" }) });
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  const { attemptId, questions } = (await res.json()) as { attemptId: string; questions: { id: string }[] };
  let send = () => {};
  const body = new ReadableStream<Uint8Array>({
    start(ctl) {
      send = () => {
        ctl.enqueue(new TextEncoder().encode(JSON.stringify({ questionId: questions[0].id, position: 2 })));
        ctl.close();
      };
    },
  });
  const slow = app.request("/api/answer", { method: "PUT", headers: { ...headers, cookie }, body, duplex: "half" } as RequestInit);
  await new Promise((r) => setTimeout(r, 100));
  await submitAttempt(l.db, attemptId);
  send();
  expect((await slow).status).toBe(403);
  expect((await l.db.answer.findFirstOrThrow({ where: { attemptId, questionId: questions[0].id } })).position).toBeNull();
});

describe("files that claim to be huge", () => {
  test("zip: limits per file, in total and by count; detection does not unpack", () => {
    const zip = zipSync({ "a.xml": new Uint8Array(5000), "b.xml": new Uint8Array(5000) });
    expect(Object.keys(unzipBounded(zip))).toEqual(["a.xml", "b.xml"]);
    expect(() => unzipBounded(zip, undefined, { entry: 4000, total: 99_999, count: 9 })).toThrow();
    expect(() => unzipBounded(zip, undefined, { entry: 9000, total: 9000, count: 9 })).toThrow();
    expect(() => unzipBounded(zip, undefined, { entry: 9000, total: 99_999, count: 1 })).toThrow();
    // Нестиснутий файл, що бреше про свій розмір у каталозі: рахуємо справжній.
    const stored = zipSync({ "a.xml": new Uint8Array(5000) }, { level: 0 });
    const central = stored.findIndex((_, i) => stored[i] === 0x50 && stored[i + 1] === 0x4b && stored[i + 2] === 1 && stored[i + 3] === 2);
    new DataView(stored.buffer, stored.byteOffset).setUint32(central + 24, 1, true);
    expect(() => unzipBounded(stored, undefined, { entry: 4000, total: 99_999, count: 9 })).toThrow();
    expect(detectFormat(zipSync({ "ppt/presentation.xml": strToU8("<x/>") }))).toBe("pptx");
  });

  test("old Office: a declared stream size or sector size beyond the file is an error, not an allocation", () => {
    const good = new Uint8Array(readFileSync(join(import.meta.dirname, "../fixtures/decks/medytsyna.doc")));
    expect(readCfb(good).has("WordDocument")).toBe(true);
    const dir = (new DataView(good.buffer, good.byteOffset).getUint32(0x30, true) + 1) * 512;
    const huge = good.slice();
    new DataView(huge.buffer).setUint32(dir + 0x78, 0xfffffff0, true);
    expect(() => readCfb(huge)).toThrow(/Пошкоджений/);
    const repeated = good.slice();
    const rv = new DataView(repeated.buffer);
    rv.setUint32(0x50, rv.getUint32(0x4c, true), true);
    expect(() => readCfb(repeated)).toThrow(/Пошкоджений/);
    const sectors = good.slice();
    new DataView(sectors.buffer).setUint16(0x1e, 30, true);
    expect(() => readCfb(sectors)).toThrow(/Пошкоджений/);
  });

  test("old Office: thousands of tiny streams over one long chain are read quickly", () => {
    const S = 512, FAT = 109, DIR = 4000, DATA = 9500, END = 0xfffffffe;
    const file = new Uint8Array((1 + FAT + DIR + DATA) * S);
    const v = new DataView(file.buffer);
    file.set([0xd0, 0xcf, 0x11, 0xe0]);
    v.setUint16(0x1e, 9, true);
    v.setUint16(0x20, 6, true);
    v.setUint32(0x30, FAT, true); // каталог
    v.setUint32(0x3c, END, true);
    v.setUint32(0x44, END, true);
    for (let i = 0; i < 109; i++) v.setUint32(0x4c + i * 4, i < FAT ? i : 0xffffffff, true);
    const next = (s: number, n: number) => v.setUint32(S + s * 4, n, true);
    for (let i = 0; i < DIR; i++) next(FAT + i, i === DIR - 1 ? END : FAT + i + 1);
    for (let i = 0; i < DATA; i++) next(FAT + DIR + i, i === DATA - 1 ? END : FAT + DIR + i + 1);
    for (let i = 0; i < DIR * 4; i++) {
      const at = (1 + FAT) * S + i * 128;
      const name = i ? `s${i}` : "Root Entry";
      for (let c = 0; c < name.length; c++) v.setUint16(at + c * 2, name.charCodeAt(c), true);
      v.setUint16(at + 0x40, name.length * 2 + 2, true);
      file[at + 0x42] = i ? 2 : 5;
      v.setUint32(at + 0x74, i ? FAT + DIR : END, true);
      v.setUint32(at + 0x78, i ? 1 : 0, true);
    }
    const started = performance.now();
    expect(readCfb(file).size).toBe(DIR * 4 - 1);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
