import { describe, expect, test } from "vitest";

import { deviceCode, deviceTag } from "@/lib/device-code";
import { createPupilApp } from "@/pupil/routes";
import { allowPendingDevice, releaseAttempt } from "@/server/sessions";

import { seedLesson } from "../helpers/lesson";

type Lesson = Awaited<ReturnType<typeof seedLesson>>;
type Json = Record<string, unknown> & { error?: string; message?: string };

/** Телефон учня: своя кука й свій id пристрою. */
function phone(l: Lesson, deviceId: string, now?: () => Date) {
  const app = createPupilApp({ db: l.db, key: l.key, now });
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(path, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, json: (await res.json()) as Json };
  };
  const join = (i: number, pin?: string) => call("POST", "/api/join", { sessionId: l.session.id, pupilId: l.pupils[i].id, deviceId, ...(pin ? { pin } : {}) });
  return { call, join };
}

const attemptOf = (l: Lesson, i: number) => l.db.attempt.findFirstOrThrow({ where: { sessionId: l.session.id, pupilId: l.pupils[i].id } });

describe("join by name, no PIN", () => {
  test("a pupil taps their name and is in — nothing to remember", async () => {
    const l = await seedLesson({ joinMode: "list" });
    const a = phone(l, "phone-a-1111");
    expect(((await a.call("GET", "/api/sessions")).json as unknown as { joinMode: string }[])[0].joinMode).toBe("list");
    expect((await a.join(0)).status).toBe(200);
    const list = (await a.call("GET", `/api/sessions/${l.session.id}/pupils`)).json as unknown as { taken: boolean }[];
    expect(list.map((p) => p.taken)).toEqual([true, false, false, false]);
  });

  test("a taken name waits for the teacher; once allowed, the new phone is in and the old one is out", async () => {
    const l = await seedLesson({ joinMode: "list" });
    const a = phone(l, "phone-a-1111"), b = phone(l, "phone-b-2222");
    await a.join(0);
    const r = await b.join(0);
    expect(r.status).toBe(409);
    expect(r.json.error).toBe("other-device");
    expect(r.json.message).toMatch(/учитель підтвердить/);
    expect((await attemptOf(l, 0)).pendingDeviceId).toBe("phone-b-2222");
    const id = (await attemptOf(l, 0)).id, tag = deviceTag(l.key, id, "phone-b-2222");
    expect(r.json.message).toContain(deviceCode(tag));
    // Поки вчитель дивився на код, попросився третій телефон: дозвіл йому не дістається.
    await phone(l, "phone-c-3333").join(0);
    expect((await allowPendingDevice(l.db, l.key, id, tag)).deviceId).toBe("phone-a-1111");
    await b.join(0);
    await allowPendingDevice(l.db, l.key, id, tag);
    expect((await b.join(0)).status).toBe(200);
    expect((await a.call("GET", "/api/me")).status).toBe(401);
  });

  test("trying many made-up phones to match a code is cut off; a phone that keeps asking is not", async () => {
    const l = await seedLesson({ joinMode: "list" });
    await phone(l, "phone-a-1111").join(0);
    const b = phone(l, "phone-b-2222");
    for (let i = 0; i < 12; i++) expect((await b.join(0)).json.error).toBe("other-device");
    for (let i = 0; i < 4; i++) expect((await phone(l, `made-up-${i}`).join(0)).status).toBe(409);
    expect((await phone(l, "made-up-5").join(0)).status).toBe(429);
    expect((await attemptOf(l, 0)).pendingDeviceId).toBe("made-up-3");
    expect((await b.join(0)).json.error).toBe("other-device");
  });

  test("at most 5 different phones from one address in any 5 minutes, also when they come spaced out or at once", async () => {
    const l = await seedLesson({ joinMode: "list" });
    await phone(l, "phone-a-1111").join(0);
    const start = Date.now(), admitted: number[] = [];
    for (let i = 0; i < 40; i++) {
      const at = start + i * 30_000;
      if ((await phone(l, `spaced-out-${i}`, () => new Date(at)).join(0)).status === 409) admitted.push(at);
    }
    for (const at of admitted) expect(admitted.filter((x) => x >= at && x < at + 5 * 60_000).length).toBeLessThanOrEqual(5);
    expect(admitted.length).toBeGreaterThan(5);

    const app = createPupilApp({ db: l.db, key: l.key, now: () => new Date(start + 86_400_000) });
    const burst = await Promise.all(Array.from({ length: 12 }, (_, i) => app.request("/api/join", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId: l.session.id, pupilId: l.pupils[0].id, deviceId: `burst-${i}-xxxx` }) })));
    expect(burst.filter((r) => r.status === 409)).toHaveLength(5);
  });

  test("one phone is one pupil in a lesson", async () => {
    const l = await seedLesson({ joinMode: "list" });
    const a = phone(l, "phone-a-1111");
    await a.join(0);
    const r = await a.join(1);
    expect(r.status).toBe(409);
    expect(r.json.error).toBe("device-used");
    expect(r.json.message).toContain("Іваненко Олег");
  });

  test("the teacher releases a name: that phone goes back to the list, and the right phone takes it", async () => {
    const l = await seedLesson({ joinMode: "list", lobby: true });
    const a = phone(l, "phone-a-1111"), b = phone(l, "phone-b-2222");
    await a.join(1);
    await releaseAttempt(l.db, (await attemptOf(l, 1)).id);
    expect((await a.call("GET", "/api/me")).status).toBe(401);
    expect((await attemptOf(l, 1)).joinedAt).toBeNull();
    expect((await b.join(1)).status).toBe(200);
  });

  test("a lesson «з PIN» still asks for the PIN (for control works)", async () => {
    const l = await seedLesson({ joinMode: "pin" });
    const a = phone(l, "phone-a-1111");
    expect((await a.join(0)).status).toBe(400);
    expect((await a.join(0, "0001")).status).toBe(401);
    expect((await a.join(0, l.pins[0])).status).toBe(200);
  });
});

describe("pupils register themselves: name and surname", () => {
  test("a new pupil types their name — added to the class, gets a variant and is on the radar", async () => {
    const l = await seedLesson({ joinMode: "list", lobby: true });
    const a = phone(l, "phone-new-1111");
    const r = await a.call("POST", "/api/register", { sessionId: l.session.id, name: "  марко   ковальчук ", deviceId: "phone-new-1111" });
    expect(r.status).toBe(200);
    expect(r.json.pupil).toBe("Марко Ковальчук");
    const pupil = await l.db.pupil.findFirstOrThrow({ where: { classId: l.klass.id, fullName: "Марко Ковальчук" } });
    expect(r.json.pupilId).toBe(pupil.id);
    const attempt = await l.db.attempt.findFirstOrThrow({ where: { sessionId: l.session.id, pupilId: pupil.id } });
    expect(attempt.deviceId).toBe("phone-new-1111");
    expect(attempt.joinedAt).not.toBeNull();
    expect(JSON.parse(attempt.variant).length).toBe(5);
    // Наступного разу — той самий учень, хоч і вписав інакше.
    const again = await a.call("POST", "/api/register", { sessionId: l.session.id, name: "Ковальчук Марко", deviceId: "phone-new-1111" });
    expect(again.status).toBe(200);
    expect(await l.db.pupil.count({ where: { classId: l.klass.id, fullName: "Марко Ковальчук" } })).toBe(1);
  });

  test("a pupil from the list types the name in any order and case — no duplicate", async () => {
    const l = await seedLesson({ joinMode: "list", lobby: true });
    const a = phone(l, "phone-m-2222");
    const r = await a.call("POST", "/api/register", { sessionId: l.session.id, name: "марія петренко", deviceId: "phone-m-2222" });
    expect(r.status).toBe(200);
    expect(r.json.pupilId).toBe(l.pupils[1].id);
    expect(await l.db.pupil.count({ where: { classId: l.klass.id } })).toBe(4);
  });

  test("namesakes go to the list; bad names, PIN lessons and a second name from one phone are refused", async () => {
    const l = await seedLesson({ joinMode: "list", lobby: true });
    const a = phone(l, "phone-o-3333");
    const two = await a.call("POST", "/api/register", { sessionId: l.session.id, name: "Олег Іваненко", deviceId: "phone-o-3333" });
    expect(two.status).toBe(409);
    expect(two.json.error).toBe("several");
    for (const bad of ["Олег", "Олег Іваненко!", "Олег Іваненко Петрович Тарасович Микола"]) {
      const r = await a.call("POST", "/api/register", { sessionId: l.session.id, name: bad, deviceId: "phone-o-3333" });
      expect(r.status).toBe(400);
      expect(r.json.error).toBe("bad-name");
    }
    expect((await a.call("POST", "/api/register", { sessionId: l.session.id, name: "Ганна Шевчук", deviceId: "phone-o-3333" })).status).toBe(200);
    const other = await a.call("POST", "/api/register", { sessionId: l.session.id, name: "Інна Новак", deviceId: "phone-o-3333" });
    expect(other.status).toBe(409);
    expect(other.json.error).toBe("device-used");
    expect(await l.db.pupil.count({ where: { classId: l.klass.id, fullName: "Інна Новак" } })).toBe(0);

    const pinLesson = await seedLesson({ joinMode: "pin", lobby: true });
    const p = phone(pinLesson, "phone-p-4444");
    expect((await p.call("POST", "/api/register", { sessionId: pinLesson.session.id, name: "Марко Ковальчук", deviceId: "phone-p-4444" })).json.error).toBe("pin-mode");
  });
});
