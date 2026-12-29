import { describe, expect, test } from "vitest";

import type { Llm } from "@/lib/llm/client";
import type { VariantItem } from "@/lib/variants/build";
import { createPupilApp } from "@/pupil/routes";
import { handleGrade } from "@/server/grading";
import { closeExpiredSessions, closeSession, COUNTDOWN_MS, createSession, ensureAttempt, startSessionForAll } from "@/server/sessions";

import { seedLesson } from "../helpers/lesson";

type Lesson = Awaited<ReturnType<typeof seedLesson>>;
type Me = Record<string, unknown> & { questions: { id: string; options?: string[] }[] };

/** Телефон учня з власною кукою і годинником сервера `clock`. */
function phone(l: Lesson, clock: () => Date = () => new Date()) {
  const app = createPupilApp({ db: l.db, key: l.key, now: clock });
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(path, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, json: (await res.json()) as Me };
  };
  const join = (i: number) => call("POST", "/api/join", { sessionId: l.session.id, pupilId: l.pupils[i].id, pin: l.pins[i], deviceId: `phone-${i}-aaaa` });
  return { call, join };
}

async function variantOf(l: Lesson, i: number) {
  const a = await l.db.attempt.findFirstOrThrow({ where: { sessionId: l.session.id, pupilId: l.pupils[i].id } });
  return JSON.parse(a.variant) as VariantItem[];
}

/** «Так» на перший критерій, якщо у відповіді є слово «факт». */
const grader: Llm = {
  async chatJson<T>(req: { user: string }) {
    const yes = /факт/i.test(req.user.split("<<<ВІДПОВІДЬ\n")[1] ?? "");
    const data = { criteria: [{ evidence: yes ? "факт" : "", verdict: yes ? "так" : "ні", comment: "" }, { evidence: "", verdict: "ні", comment: "" }], manipulation: false, confidence: "висока", feedback: "" };
    return { data: data as T, raw: "", ms: 1, outTokens: 1 };
  },
};

describe("lobby and start for all", () => {
  test("a short variant has no repeated content and grades only the questions actually given", async () => {
    const l = await seedLesson({ lobby: true });
    await l.db.question.updateMany({ where: { testId: l.test.id }, data: { text: "Яка речовина виділяється під час фотосинтезу?", answer: "Кисень" } });
    l.session = await createSession(l.db, { testId: l.test.id, classId: l.klass.id, joinMode: "pin" });
    for (let i = 0; i < l.pupils.length; i++) expect(await variantOf(l, i)).toHaveLength(1);
    // Учень, якого додали пізніше, проходить ту саму перевірку схожості.
    const pupil = await l.db.pupil.create({ data: { classId: l.klass.id, fullName: "Новий учень", pinHash: "unused", position: 5 } });
    const late = await ensureAttempt(l.db, l.session.id, pupil.id);
    expect(JSON.parse(late.variant)).toHaveLength(1);
    l.session = await startSessionForAll(l.db, l.session.id, new Date(Date.now() - 60_000));
    for (const [i, correct] of [[0, true], [1, false]] as const) {
      const p = phone(l);
      const me = await p.join(i);
      expect(me.json.questions).toHaveLength(1);
      const [item] = await variantOf(l, i);
      const position = (item.order!.indexOf(0) + (correct ? 0 : 1)) % 4;
      expect((await p.call("PUT", "/api/answer", { questionId: item.questionId, position })).status).toBe(200);
      const done = await p.call("POST", "/api/submit");
      expect(done.status).toBe(200);
      const attempt = await l.db.attempt.findUniqueOrThrow({ where: { sessionId_pupilId: { sessionId: l.session.id, pupilId: l.pupils[i].id } } });
      expect(attempt).toMatchObject({ maxPoints: 1, points: correct ? 1 : 0, grade12: correct ? 12 : 1 });
    }
  });
  test("pupils join and wait: no questions until the teacher starts", async () => {
    const l = await seedLesson({ lobby: true });
    expect(l.session.startsAt).toBeNull();
    const a = phone(l), b = phone(l);
    const joined = await a.join(0);
    expect(joined.status).toBe(200);
    expect(joined.json).toMatchObject({ status: "ready", startsAt: null, questions: [], answers: {}, lobby: { joined: 1, total: 4 }, className: "7-Б", counts: { choice: 5, written: 0 } });
    await b.join(1);
    expect((await a.call("GET", "/api/me")).json.lobby).toEqual({ joined: 2, total: 4 });
    const [first] = await variantOf(l, 0);
    expect((await a.call("PUT", "/api/answer", { questionId: first.questionId, position: 1 })).json.error).toBe("not-started");
    expect((await a.call("POST", "/api/submit")).status).toBe(403);
    expect((await l.db.attempt.findFirstOrThrow({ where: { pupilId: l.pupils[0].id } })).joinedAt).not.toBeNull();
  });

  test("one countdown for everyone; questions only from startsAt; the clock runs from the start", async () => {
    const l = await seedLesson({ lobby: true, timeLimitMin: 20 });
    let t = new Date("2026-10-19T08:30:00Z");
    const a = phone(l, () => t);
    await a.join(0);
    const s = await startSessionForAll(l.db, l.session.id, t);
    expect(s.startsAt).toEqual(new Date(t.getTime() + COUNTDOWN_MS));
    expect(s.endsAt).toEqual(new Date(t.getTime() + COUNTDOWN_MS + 20 * 60_000));
    expect((await startSessionForAll(l.db, l.session.id, new Date(t.getTime() + 2000))).startsAt).toEqual(s.startsAt);
    const counting = (await a.call("GET", "/api/me")).json;
    expect(counting).toMatchObject({ startsAt: s.startsAt!.toISOString(), questions: [] });
    t = new Date(s.startsAt!.getTime());
    const go = (await a.call("GET", "/api/me")).json;
    expect(go).toMatchObject({ status: "in_progress", lobby: null });
    expect(go.questions).toHaveLength(5);
  });

  test("a pupil who joins after the start begins at once and ends with everyone", async () => {
    const l = await seedLesson({ lobby: true, timeLimitMin: 20 });
    const s = await startSessionForAll(l.db, l.session.id, new Date());
    const late = phone(l, () => new Date(s.startsAt!.getTime() + 5 * 60_000));
    const r = await late.join(2);
    expect(r.json).toMatchObject({ status: "in_progress", endsAt: s.endsAt!.toISOString() });
    expect(r.json.questions).toHaveLength(5);
  });

  test("a lobby nobody started never runs out of time", async () => {
    const l = await seedLesson({ lobby: true, timeLimitMin: 5 });
    const old = await createSession(l.db, { testId: l.test.id, classId: l.klass.id, now: new Date(Date.now() - 60 * 60_000) });
    expect(old.endsAt).toBeNull();
    await l.db.setting.create({ data: { key: "pupil_heartbeat", value: new Date().toISOString() } });
    expect(await closeExpiredSessions(l.db)).toBe(0);
  });
});

describe("after the submit", () => {
  async function submitWritten(l: Lesson, i: number, text: string) {
    const p = phone(l);
    const me = (await p.join(i)).json;
    const variant = await variantOf(l, i);
    let k = 0;
    for (const q of me.questions) {
      const item = variant.find((v) => v.questionId === q.id)!;
      if (q.options) await p.call("PUT", "/api/answer", { questionId: q.id, position: k++ < 3 ? item.order!.indexOf(0) : (item.order!.indexOf(0) + 1) % 4, changedAt: new Date().toISOString() });
      else await p.call("PUT", "/api/answer", { questionId: q.id, text, changedAt: new Date().toISOString() });
    }
    return { p, done: (await p.call("POST", "/api/submit")).json };
  }

  test("the pupil sees how the check goes, and the page finds the grade by itself", async () => {
    const l = await seedLesson({ written: 2 });
    const { p, done } = await submitWritten(l, 0, "Важливий факт.");
    expect(done).toMatchObject({ status: "submitted", result: null, review: null, grading: { choice: 5, written: ["queued", "queued"], ahead: 0, busy: false } });
    expect((done.grading as { msPerAnswer: number }).msPerAnswer).toBeGreaterThan(0);
    await l.db.job.updateMany({ where: { kind: "grade" }, data: { status: "running", startedAt: new Date() } });
    expect((await p.call("GET", "/api/me")).json.grading).toMatchObject({ written: ["running", "queued"] });
    const attemptId = done.attemptId as string;
    await handleGrade(l.db, grader, { attemptId });
    const graded = (await p.call("GET", "/api/me")).json;
    expect(graded).toMatchObject({ status: "graded", grading: null, result: { points: 5, maxPoints: 9 } });
  });

  test("answers of pupils who submitted earlier are counted as the queue ahead", async () => {
    const l = await seedLesson({ written: 2 });
    await submitWritten(l, 0, "Факт.");
    const { done } = await submitWritten(l, 1, "Факт.");
    expect(done.grading).toMatchObject({ written: ["queued", "queued"], ahead: 2 });
  });

  test("my answers: ✓/✕ and, under each mistake, the right option — right after the check", async () => {
    const l = await seedLesson();
    expect(l.session.showAnswers).toBe("immediately");
    const { done } = await submitWritten(l, 3, "");
    const review = done.review as { n: number; mark: string; yours: string | null; right: string | null; points: number }[];
    expect(review.map((r) => r.mark)).toEqual(["ok", "ok", "ok", "miss", "miss"]);
    expect(review[0].yours).toMatch(/^Правильна \d+$/);
    expect(review[3].yours).toMatch(/^Хибна \d+[абв]$/);
    expect(review[3].right).toMatch(/^Правильна \d+$/);
    expect(review[0].right).toBeNull();
    expect(done.rightShown).toBe(true);
    expect(JSON.stringify(done)).not.toMatch(/"answer"|"order"|"correct"|"distractors"|"quote"/);
  });

  test("a written answer without the full score shows the model answer", async () => {
    const l = await seedLesson({ written: 2 });
    const { p, done } = await submitWritten(l, 0, "Важливий факт.");
    await handleGrade(l.db, grader, { attemptId: done.attemptId as string });
    const written = ((await p.call("GET", "/api/me")).json.review as { type: string; mark: string; right: string | null }[]).filter((r) => r.type === "written");
    expect(written).toHaveLength(2);
    for (const r of written) expect(r.right).toBe(r.mark === "ok" ? null : "Зразок");
    expect(written.some((r) => r.right === "Зразок")).toBe(true);
  });

  test("on a test with the answers after the end, the right options appear only once the teacher ends it", async () => {
    const l = await seedLesson();
    await l.db.session.update({ where: { id: l.session.id }, data: { showAnswers: "after_close" } });
    const { p, done } = await submitWritten(l, 3, "");
    expect(done.rightShown).toBe(false);
    expect((done.review as { right: string | null }[]).every((r) => r.right === null)).toBe(true);
    await closeSession(l.db, l.session.id);
    const after = (await p.call("GET", "/api/me")).json;
    expect(after.rightShown).toBe(true);
    const review = after.review as { mark: string; right: string | null }[];
    expect(review[3].right).toMatch(/^Правильна \d+$/);
    expect(review[0].right).toBeNull();
  });

  test("when the grade is shown only after the teacher's review, the answers stay hidden too", async () => {
    const l = await seedLesson();
    await l.db.session.update({ where: { id: l.session.id }, data: { showGrade: "after_review" } });
    const { done } = await submitWritten(l, 3, "");
    expect(done).toMatchObject({ status: "graded", result: null, review: null });
  });
});
