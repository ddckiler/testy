import { describe, expect, test } from "vitest";

import type { VariantItem } from "@/lib/variants/build";
import { createPupilApp, pupilLabels } from "@/pupil/routes";

import { seedLesson } from "../helpers/lesson";

type Lesson = Awaited<ReturnType<typeof seedLesson>>;

function client(lesson: Lesson) {
  const app = createPupilApp({ db: lesson.db, key: lesson.key });
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(path, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, json: (await res.json()) as Record<string, unknown> & { questions?: { id: string; options?: string[] }[] } };
  };
  return { call, forget: () => (cookie = "") };
}

const join = (l: Lesson, c: ReturnType<typeof client>, i: number, deviceId = `device-${i}-aaaa`, pin = l.pins[i]) =>
  c.call("POST", "/api/join", { sessionId: l.session.id, pupilId: l.pupils[i].id, pin, deviceId });

describe("pupil api", () => {
  test("lists the open session and pupils with same name stay distinct", async () => {
    const l = await seedLesson();
    const c = client(l);
    expect((await c.call("GET", "/api/sessions")).json).toEqual([{ id: l.session.id, test: "Фотосинтез — перевірка", className: "7-Б", joinMode: "pin" }]);
    const pupils = (await c.call("GET", `/api/sessions/${l.session.id}/pupils`)).json as unknown as { id: string; label: string }[];
    expect(pupils.map((p) => p.label)).toEqual(["Іваненко Олег", "Петренко Марія", "Іваненко Олег (2)", "Шевчук Ганна"]);
    expect(new Set(pupils.map((p) => p.id)).size).toBe(4);
    expect(pupilLabels([{ id: "a", fullName: "А" }]).map((p) => p.label)).toEqual(["А"]);
  });

  test("wrong pin 401 then 429 after 5", async () => {
    const l = await seedLesson();
    const c = client(l);
    for (let i = 0; i < 5; i++) expect((await join(l, c, 0, undefined, "0001")).status).toBe(401);
    const r = await join(l, c, 0);
    expect(r.status).toBe(429);
    expect(r.json.message).toBe("Забагато невдалих спроб. Спробуй через 5 хв.");
  });

  test("join twice on same device returns same variant and saved answers", async () => {
    const l = await seedLesson();
    const c = client(l);
    const first = await join(l, c, 1);
    expect(first.status).toBe(200);
    expect(first.json.questions).toHaveLength(5);
    const q = first.json.questions![0];
    expect((await c.call("PUT", "/api/answer", { questionId: q.id, position: 2, changedAt: new Date().toISOString() })).status).toBe(200);
    c.forget();
    const again = await join(l, c, 1);
    expect(again.json.questions).toEqual(first.json.questions);
    expect(again.json.answers).toEqual({ [q.id]: { position: 2, text: null } });
  });

  test("other device gets 409 and waits for the teacher", async () => {
    const l = await seedLesson();
    const c = client(l);
    await join(l, c, 2);
    c.forget();
    const r = await join(l, c, 2, "another-phone-1");
    expect(r.status).toBe(409);
    expect(r.json.error).toBe("other-device");
    expect((await l.db.attempt.findFirstOrThrow({ where: { pupilId: l.pupils[2].id } })).pendingDeviceId).toBe("another-phone-1");
  });

  test("variant never contains the correct answer marker", async () => {
    const l = await seedLesson();
    const c = client(l);
    const r = await join(l, c, 0);
    const text = JSON.stringify(r.json);
    expect(text).not.toMatch(/"answer"|"order"|"correct"|"distractors"|"quote"/);
    for (const q of r.json.questions!) expect(q.options).toHaveLength(4);
  });

  test("answer upsert keeps newer", async () => {
    const l = await seedLesson();
    const c = client(l);
    const q = (await join(l, c, 0)).json.questions![0];
    await c.call("PUT", "/api/answer", { questionId: q.id, position: 3, changedAt: "2026-10-18T10:00:05Z" });
    expect((await c.call("PUT", "/api/answer", { questionId: q.id, position: 1, changedAt: "2026-10-18T10:00:01Z" })).json).toEqual({ ok: true, kept: "newer" });
    expect((await c.call("GET", "/api/me")).json.answers).toEqual({ [q.id]: { position: 3, text: null } });
  });

  test("submit scores choice and sets grade12", async () => {
    const l = await seedLesson();
    const c = client(l);
    const r = await join(l, c, 3);
    const attempt = await l.db.attempt.findFirstOrThrow({ where: { pupilId: l.pupils[3].id } });
    const variant = JSON.parse(attempt.variant) as VariantItem[];
    // правильно на 3 з 5: позиція правильного — там, де order[p] === 0
    for (const [i, q] of r.json.questions!.entries()) {
      const correctPos = variant.find((v) => v.questionId === q.id)!.order!.indexOf(0);
      await c.call("PUT", "/api/answer", { questionId: q.id, position: i < 3 ? correctPos : (correctPos + 1) % 4, changedAt: new Date().toISOString() });
    }
    const done = await c.call("POST", "/api/submit");
    expect(done.json.status).toBe("graded");
    expect(done.json.result).toEqual({ points: 3, maxPoints: 5, grade12: 8 });
    expect((await c.call("PUT", "/api/answer", { questionId: r.json.questions![0].id, position: 0 })).status).toBe(403);
  });

  test("pupil added after start still gets a variant", async () => {
    const l = await seedLesson();
    const late = await l.db.pupil.create({ data: { classId: l.klass.id, fullName: "Новенький Іван", pinHash: (await l.db.pupil.findFirstOrThrow()).pinHash, position: 9 } });
    const c = client(l);
    const r = await c.call("POST", "/api/join", { sessionId: l.session.id, pupilId: late.id, pin: l.pins[0], deviceId: "late-device-1" });
    expect(r.status).toBe(200);
    expect(r.json.questions).toHaveLength(5);
  });

  test("written answers wait for the AI and queue a grade job", async () => {
    const l = await seedLesson({ written: 1 });
    const c = client(l);
    const r = await join(l, c, 0);
    const w = r.json.questions!.find((q) => !q.options)!;
    await c.call("PUT", "/api/answer", { questionId: w.id, text: "Моя відповідь", changedAt: new Date().toISOString() });
    const done = await c.call("POST", "/api/submit");
    expect(done.json.status).toBe("submitted");
    expect(done.json.result).toBeNull();
    expect(await l.db.job.count({ where: { kind: "grade" } })).toBe(1);
  });
});

describe("time limit", () => {
  test("after the deadline answers are refused and the attempt is submitted", async () => {
    const l = await seedLesson();
    let clock = new Date();
    const app = createPupilApp({ db: l.db, key: l.key, now: () => clock });
    let cookie = "";
    const call = async (method: string, path: string, body?: unknown) => {
      const res = await app.request(path, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const set = res.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      return { status: res.status, json: (await res.json()) as { status?: string; questions?: { id: string }[]; serverNow?: string } };
    };
    await l.db.session.update({ where: { id: l.session.id }, data: { endsAt: new Date(clock.getTime() + 10 * 60_000) } });
    const joined = await call("POST", "/api/join", { sessionId: l.session.id, pupilId: l.pupils[0].id, pin: l.pins[0], deviceId: "device-time-1" });
    expect(joined.json.serverNow).toBe(clock.toISOString());
    clock = new Date(clock.getTime() + 11 * 60_000);
    expect((await call("PUT", "/api/answer", { questionId: joined.json.questions![0].id, position: 1 })).status).toBe(403);
    expect((await call("GET", "/api/me")).json.status).toBe("graded");
    expect((await call("POST", "/api/join", { sessionId: l.session.id, pupilId: l.pupils[1].id, pin: l.pins[1], deviceId: "device-time-2" })).status).toBe(404);
  });

  test("expired sessions are closed by the worker sweep", async () => {
    const { closeExpiredSessions } = await import("@/server/sessions");
    const l = await seedLesson();
    await l.db.session.update({ where: { id: l.session.id }, data: { endsAt: new Date(Date.now() - 1000) } });
    // Сервер учня давно не подавав ознак життя (ноутбук спав) — не закриваємо: він ще зсуне час.
    await l.db.setting.create({ data: { key: "pupil_heartbeat", value: new Date(Date.now() - 10 * 60_000).toISOString() } });
    expect(await closeExpiredSessions(l.db)).toBe(0);
    await l.db.setting.update({ where: { key: "pupil_heartbeat" }, data: { value: new Date().toISOString() } });
    expect(await closeExpiredSessions(l.db)).toBe(1);
    expect((await l.db.session.findUniqueOrThrow({ where: { id: l.session.id } })).status).toBe("closed");
  });
});

describe("review fixes", () => {
  test("a burst of parallel wrong PINs is still limited to 5 checks", async () => {
    const l = await seedLesson();
    const app = createPupilApp({ db: l.db, key: l.key });
    const tries = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        app.request("/api/join", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId: l.session.id, pupilId: l.pupils[0].id, pin: String(1000 + i), deviceId: `burst-device-${i}` }) }),
      ),
    );
    const codes = tries.map((r) => r.status);
    expect(codes.filter((c) => c === 401).length).toBeLessThanOrEqual(5);
    expect(codes.filter((c) => c === 429).length).toBeGreaterThanOrEqual(7);
  });

  test("answer time from a phone clock in the future is clamped to server time", async () => {
    const l = await seedLesson();
    const c = client(l);
    const q = (await join(l, c, 0)).json.questions![0];
    await c.call("PUT", "/api/answer", { questionId: q.id, position: 1, changedAt: "2099-01-01T00:00:00Z" });
    const saved = await l.db.answer.findFirstOrThrow({ where: { questionId: q.id } });
    expect(saved.changedAt.getTime()).toBeLessThanOrEqual(Date.now());
    expect((await c.call("PUT", "/api/answer", { questionId: q.id, position: 1.5 })).status).toBe(200);
    expect((await l.db.answer.findFirstOrThrow({ where: { questionId: q.id } })).position).toBeNull();
  });
});
