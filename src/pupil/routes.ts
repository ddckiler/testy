import { Hono, type Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";

import { verifySecret } from "@/lib/auth/password";
import { THROTTLE_RULES, throttleMessage, throttleState, type ThrottleKind } from "@/lib/auth/throttle";
import { PUPIL_COOKIE, signPupilToken, verifyPupilToken } from "@/lib/auth/tokens";
import { deviceCode, deviceTag } from "@/lib/device-code";
import { pupilLabels } from "@/lib/pupil-labels";
import { cleanPupilName, sameName } from "@/lib/pupil-name";
import type { VariantItem } from "@/lib/variants/build";
import type { Prisma } from "@/generated/prisma/client";
import type { Db } from "@/server/db";
import { gradeMsPerAnswer } from "@/server/grading";
import { registerPupil } from "@/server/pupils";
import { ensureAttempt, submitAttempt } from "@/server/sessions";

export type PupilDeps = { db: Db; key: Uint8Array; now?: () => Date; clientIp?: (c: Context) => string };

const err = (c: Context, status: 400 | 401 | 403 | 404 | 409 | 429, error: string, message: string) => c.json({ error, message }, status);

export { pupilLabels };

type AttemptRow = Prisma.AttemptGetPayload<{ include: { answers: true } }>;
type QuestionRow = Prisma.QuestionGetPayload<object>;

/**
 * API сторінки учня. Правильних відповідей тут немає, поки учень пише:
 * їх видно лише в «Моїх відповідях» після перевірки, а на контрольних — коли
 * вчитель завершив тест.
 */
export function createPupilApp(deps: PupilDeps): Hono {
  const { db, key } = deps;
  const now = deps.now ?? (() => new Date());
  const ipOf = deps.clientIp ?? (() => "unknown");
  const app = new Hono();

  async function blocked(kind: ThrottleKind, k: string) {
    const rule = THROTTLE_RULES[kind];
    const at = now();
    const recent = await db.authAttempt.findMany({ where: { kind, key: k, createdAt: { gt: new Date(at.getTime() - rule.windowMs) } }, orderBy: { createdAt: "desc" }, take: rule.limit });
    return throttleState(recent.map((r) => r.createdAt), rule, at);
  }

  let deviceQueue: Promise<unknown> = Promise.resolve();
  /**
   * Чи просилося з цієї адреси забагато різних телефонів. Той самий телефон, що чекає й питає знову, рахується раз;
   * відхилений у лічильник не потрапляє. Перевірки йдуть по черзі, щоб пачка запитів не пройшла разом.
   */
  function tooManyDevices(prefix: string, tag: string): Promise<boolean> {
    const run = async () => {
      const at = now();
      const createdAt = { gt: new Date(at.getTime() - THROTTLE_RULES.DEVICE.windowMs) };
      const key = prefix + tag;
      if (await db.authAttempt.findFirst({ where: { kind: "DEVICE", key, createdAt } })) return false;
      if ((await db.authAttempt.count({ where: { kind: "DEVICE", key: { startsWith: prefix }, createdAt } })) >= THROTTLE_RULES.DEVICE.limit) return true;
      await db.authAttempt.create({ data: { kind: "DEVICE", key, createdAt: at } });
      return false;
    };
    const result = deviceQueue.then(run, run);
    deviceQueue = result.catch(() => undefined);
    return result;
  }

  /** Збір: скільки учнів уже на зв'язку — радар на телефоні без імен. */
  async function lobbyOf(sessionId: string) {
    const [joined, total] = await Promise.all([db.attempt.count({ where: { sessionId, joinedAt: { not: null } } }), db.attempt.count({ where: { sessionId } })]);
    return { joined, total };
  }

  /**
   * Хід перевірки після здачі: вибір перевірено одразу, письмові — по черзі.
   * `ahead` — скільки письмових відповідей інших учнів ШІ перевірить раніше,
   * `busy` — ШІ ще закінчує іншу задачу (складання питань).
   */
  async function gradingOf(a: AttemptRow, variant: VariantItem[], qs: Map<string, QuestionRow>) {
    const answers = new Map(a.answers.map((x) => [x.questionId, x]));
    const written = variant.flatMap((v) => (qs.get(v.questionId)?.type === "written" ? [v.questionId] : []));
    const job = await db.job.findFirst({ where: { kind: "grade", status: { in: ["queued", "running"] }, payload: { contains: a.id } }, orderBy: { createdAt: "asc" } });
    let next = true;
    const states = written.map((id) => {
      const x = answers.get(id);
      if (x && x.gradedBy === "held" && x.teacherPoints === null) return "teacher";
      if (x && (x.points !== null || x.teacherPoints !== null)) return "done";
      const state = next && job?.status === "running" ? "running" : "queued";
      next = false;
      return state;
    });
    let ahead = 0;
    if (job?.status !== "running") {
      const before = await db.job.findMany({ where: { kind: "grade", status: { in: ["queued", "running"] }, ...(job ? { createdAt: { lte: job.createdAt }, id: { not: job.id } } : {}) }, select: { payload: true } });
      const ids = before.map((j) => (JSON.parse(j.payload) as { attemptId: string }).attemptId).filter((id) => id !== a.id);
      if (ids.length) ahead = await db.answer.count({ where: { attemptId: { in: ids }, points: null, teacherPoints: null, gradedBy: null, question: { type: "written" } } });
    }
    const busy = (await db.job.count({ where: { status: "running", kind: { not: "grade" } } })) > 0;
    const held = a.answers.filter((x) => x.gradedBy === "held" && x.teacherPoints === null).length;
    return { choice: variant.length - written.length, written: states, ahead, busy, held, msPerAnswer: await gradeMsPerAnswer(db) };
  }

  /**
   * «Мої відповіді»: ✓/✕ і бали по кожному питанню, а де не повний бал —
   * правильна відповідь (у письмовому — зразок), якщо `rightShown`.
   */
  function reviewOf(a: AttemptRow, variant: VariantItem[], qs: Map<string, QuestionRow>, rightShown: boolean) {
    const answers = new Map(a.answers.map((x) => [x.questionId, x]));
    return variant.flatMap((item, i) => {
      const q = qs.get(item.questionId);
      if (!q) return [];
      const x = answers.get(q.id);
      const points = (x && (x.teacherPoints ?? x.points)) ?? 0;
      const mark = points >= q.maxPoints ? "ok" : points > 0 ? "part" : "miss";
      const all = [q.answer, ...(JSON.parse(q.distractors) as string[])];
      const yours = item.order ? (typeof x?.position === "number" ? all[item.order[x.position]] : null) : (x?.text ?? null);
      return [{ n: i + 1, type: q.type, text: q.text, yours, points, maxPoints: q.maxPoints, mark, right: rightShown && mark !== "ok" ? (item.order ? q.answer : q.reference || null) : null }];
    });
  }

  async function view(attemptId: string) {
    const a = await db.attempt.findUniqueOrThrow({ where: { id: attemptId }, include: { answers: true, pupil: true, session: { include: { test: true, class: true } } } });
    const variant = JSON.parse(a.variant) as VariantItem[];
    const qs = new Map((await db.question.findMany({ where: { id: { in: variant.map((v) => v.questionId) } } })).map((q) => [q.id, q]));
    const at = now();
    // Питання — лише від старту: під час збору й відліку їх не видно навіть у відповіді сервера.
    const started = !!a.session.startsAt && at >= a.session.startsAt;
    const showResult = a.status === "graded" && a.session.showGrade === "immediately";
    // Правильні відповіді — разом з оцінкою, а на контрольних — коли вчитель завершить тест, щоб ніхто не підглянув.
    const rightShown = showResult && (a.session.showAnswers === "immediately" || a.session.status === "closed");
    const written = variant.filter((v) => qs.get(v.questionId)?.type === "written").length;
    return {
      serverNow: at.toISOString(),
      attemptId: a.id,
      status: a.status,
      closed: a.session.status === "closed",
      pupil: a.pupil.fullName,
      pupilId: a.pupilId,
      test: a.session.test.title,
      className: a.session.class.name,
      startsAt: a.session.startsAt?.toISOString() ?? null,
      endsAt: a.session.endsAt?.toISOString() ?? null,
      timeLimitMin: a.session.test.timeLimitMin,
      counts: { choice: variant.length - written, written },
      lobby: started ? null : await lobbyOf(a.sessionId),
      questions: started
        ? variant.flatMap((item) => {
            const q = qs.get(item.questionId);
            if (!q) return [];
            const all = [q.answer, ...(JSON.parse(q.distractors) as string[])];
            return [{ id: q.id, type: q.type, text: q.text, maxPoints: q.maxPoints, ...(item.order ? { options: item.order.map((j) => all[j]) } : {}) }];
          })
        : [],
      answers: started ? Object.fromEntries(a.answers.map((x) => [x.questionId, { position: x.position, text: x.text }])) : {},
      grading: a.status === "submitted" ? await gradingOf(a, variant, qs) : null,
      result: showResult ? { points: a.points, maxPoints: a.maxPoints, grade12: a.grade12 } : null,
      review: showResult ? reviewOf(a, variant, qs, rightShown) : null,
      rightShown,
      tagNo: showResult ? await db.attempt.count({ where: { pupilId: a.pupilId, status: "graded", gradedAt: { lte: a.gradedAt ?? at } } }) : null,
    };
  }

  /**
   * Спроба з куки; кука чинна лише на тому пристрої, за яким спроба закріплена.
   * Тест почався — учень, що чекав на збір, починає з усіма. Час вийшов —
   * спроба здається тут же, хоч би що учень робив.
   */
  async function current(c: Context) {
    const claims = await verifyPupilToken(getCookie(c, PUPIL_COOKIE), key);
    if (!claims) return null;
    const a = await db.attempt.findUnique({ where: { id: claims.attemptId }, include: { session: true } });
    if (!a || a.deviceId !== claims.deviceId) return null;
    const at = now();
    if (a.status === "ready" && a.session.status === "open" && a.session.startsAt && at >= a.session.startsAt) {
      await db.attempt.updateMany({ where: { id: a.id, status: "ready" }, data: { status: "in_progress", startedAt: a.session.startsAt } });
      return db.attempt.findUniqueOrThrow({ where: { id: a.id }, include: { session: true } });
    }
    if (a.status === "in_progress" && a.session.endsAt && at >= a.session.endsAt) {
      await submitAttempt(db, a.id, at);
      return db.attempt.findUniqueOrThrow({ where: { id: a.id }, include: { session: true } });
    }
    return a;
  }

  const notStarted = (s: { startsAt: Date | null }) => !s.startsAt || now() < s.startsAt;

  app.get("/api/sessions", async (c) => {
    const sessions = await db.session.findMany({ where: { status: "open" }, include: { test: true, class: true }, orderBy: { openedAt: "desc" } });
    return c.json(sessions.map((s) => ({ id: s.id, test: s.test.title, className: s.class.name, joinMode: s.joinMode })));
  });

  app.get("/api/sessions/:id/pupils", async (c) => {
    const s = await db.session.findUnique({ where: { id: c.req.param("id") } });
    if (!s || s.status !== "open") return err(c, 404, "no-session", "Цей тест уже закрито.");
    const pupils = await db.pupil.findMany({ where: { classId: s.classId, removedAt: null }, orderBy: { position: "asc" } });
    // Хто вже на зв'язку — щоб учень не натиснув чуже ім'я випадково.
    const taken = new Set((await db.attempt.findMany({ where: { sessionId: s.id, deviceId: { not: null } }, select: { pupilId: true } })).map((a) => a.pupilId));
    return c.json(pupilLabels(pupils).map((p) => ({ ...p, taken: taken.has(p.id) })));
  });

  app.post("/api/join", async (c) => {
    const body = await c.req.json<{ sessionId?: string; pupilId?: string; pin?: string; deviceId?: string }>().catch(() => ({}) as Record<string, never>);
    const { sessionId, pupilId, pin, deviceId } = body;
    if (!sessionId || !pupilId || !deviceId || !/^[\w-]{8,64}$/.test(deviceId)) return err(c, 400, "bad-request", "Щось пішло не так. Онови сторінку.");
    const session = await openSession(c, sessionId);
    if (session instanceof Response) return session;
    const pupil = await db.pupil.findUnique({ where: { id: pupilId } });
    if (!pupil || pupil.classId !== session.classId || pupil.removedAt) return err(c, 404, "no-pupil", "Тебе немає в списку цього класу. Скажи вчителю.");
    return joinAs(c, session, pupil, deviceId, pin);
  });

  /**
   * Учень сам вписує ім'я й прізвище: є в класі — заходить ним, немає — стає
   * в кінець списку. Лише на уроках «за списком»; урок «з PIN» — з готового списку й картки.
   */
  app.post("/api/register", async (c) => {
    const body = await c.req.json<{ sessionId?: string; name?: string; deviceId?: string }>().catch(() => ({}) as Record<string, never>);
    const { sessionId, name, deviceId } = body;
    if (!sessionId || typeof name !== "string" || !deviceId || !/^[\w-]{8,64}$/.test(deviceId)) return err(c, 400, "bad-request", "Щось пішло не так. Онови сторінку.");
    const session = await openSession(c, sessionId);
    if (session instanceof Response) return session;
    if (session.joinMode === "pin") return err(c, 403, "pin-mode", "Цей тест — з PIN: знайди себе в списку.");
    const clean = cleanPupilName(name);
    if ("error" in clean) return err(c, 400, "bad-name", clean.error);
    const same = (await db.pupil.findMany({ where: { classId: session.classId, removedAt: null } })).filter((p) => sameName(clean.words, p.fullName));
    if (same.length > 1) return err(c, 409, "several", "У класі кілька учнів з таким іменем — знайди себе в списку нижче.");
    // Один телефон — один учень: перевіряємо до того, як вписати нове ім'я в клас.
    const mine = await db.attempt.findFirst({ where: { sessionId: session.id, deviceId }, include: { pupil: true } });
    if (mine && mine.pupilId !== same[0]?.id) return err(c, 409, "device-used", `З цього телефона вже зайшов учень «${mine.pupil.fullName}». Якщо помилився — скажи вчителю, він відпустить ім’я.`);
    return joinAs(c, session, same[0] ?? (await registerPupil(db, session.classId, clean.name)), deviceId);
  });

  async function openSession(c: Context, sessionId: string) {
    const session = await db.session.findUnique({ where: { id: sessionId } });
    if (!session || session.status !== "open") return err(c, 404, "no-session", "Цей тест уже закрито.");
    if (session.endsAt && now() >= session.endsAt) return err(c, 404, "no-session", "Час на цей тест вийшов.");
    return session;
  }

  /** Учень на зв'язку: своя спроба, «один телефон — один учень», чужий телефон — лише з дозволу вчителя. */
  async function joinAs(c: Context, session: { id: string; joinMode: string; startsAt: Date | null }, pupil: { id: string; pinHash: string }, deviceId: string, pin?: string): Promise<Response> {
    // Урок «з PIN» (контрольна): ще й PIN з картки. За списком — без коду, бо його забувають.
    const byPin = session.joinMode === "pin";
    if (byPin) {
      const refused = await pinRefusal(c, pupil, pin);
      if (refused) return refused;
    }

    const attempt = await ensureAttempt(db, session.id, pupil.id);
    if (!byPin) {
      // Один телефон — один учень на уроці: інакше з одного телефона можна було б «зайти» за весь клас.
      const mine = await db.attempt.findFirst({ where: { sessionId: session.id, deviceId, NOT: { id: attempt.id } }, include: { pupil: true } });
      if (mine) return err(c, 409, "device-used", `З цього телефона вже зайшов учень «${mine.pupil.fullName}». Якщо помилився — скажи вчителю, він відпустить ім’я.`);
    }
    if (attempt.deviceId && attempt.deviceId !== deviceId) {
      const tag = deviceTag(key, attempt.id, deviceId);
      if (await tooManyDevices(`${ipOf(c)}|${attempt.id}|`, tag)) return err(c, 429, "throttled", throttleMessage(THROTTLE_RULES.DEVICE.windowMs));
      await db.attempt.update({ where: { id: attempt.id }, data: { pendingDeviceId: deviceId } });
      const code = deviceCode(tag);
      return err(c, 409, "other-device", byPin ? `Тест уже почато на іншому пристрої. Попроси вчителя дозволити цей — код ${code}.` : `Це ім’я вже на зв’язку з іншого телефона. Якщо це ти — учитель підтвердить код ${code}.`);
    }
    // Збір: учень на зв'язку, але починає разом з усіма; хто прийшов після старту — одразу.
    const joinedAt = now();
    const started = !!session.startsAt && joinedAt >= session.startsAt;
    await db.attempt.update({
      where: { id: attempt.id },
      data: { deviceId, joinedAt: attempt.joinedAt ?? joinedAt, ...(attempt.status === "ready" && started ? { status: "in_progress", startedAt: joinedAt } : {}) },
    });
    setCookie(c, PUPIL_COOKIE, await signPupilToken({ attemptId: attempt.id, deviceId }, key), { httpOnly: true, sameSite: "Lax", path: "/", maxAge: 12 * 60 * 60 });
    return c.json(await view(attempt.id));
  }

  /** Перевірка PIN з лімітом спроб; повертає відмову або null, якщо PIN правильний. */
  async function pinRefusal(c: Context, pupil: { id: string; pinHash: string }, pin: string | undefined): Promise<Response | null> {
    if (!pin) return err(c, 400, "bad-request", "Введи PIN з картки.");
    const ip = ipOf(c);
    for (const [kind, k] of [["PIN", pupil.id], ["PIN_IP", ip]] as const) {
      const s = await blocked(kind, k);
      if (s.blocked) return err(c, 429, "throttled", throttleMessage(s.retryAfterMs));
    }
    // Спробу записуємо ДО перевірки PIN: інакше пачка паралельних запитів пройшла б ліміт,
    // поки scrypt рахує. Правильний PIN свою спробу знімає.
    const at = now();
    const pending = await db.$transaction([db.authAttempt.create({ data: { kind: "PIN", key: pupil.id, createdAt: at } }), db.authAttempt.create({ data: { kind: "PIN_IP", key: ip, createdAt: at } })]);
    const inWindow = await db.authAttempt.count({ where: { kind: "PIN", key: pupil.id, createdAt: { gt: new Date(at.getTime() - THROTTLE_RULES.PIN.windowMs) } } });
    if (inWindow > THROTTLE_RULES.PIN.limit) return err(c, 429, "throttled", throttleMessage(THROTTLE_RULES.PIN.windowMs));
    if (!(await verifySecret(String(pin), pupil.pinHash))) return err(c, 401, "wrong-pin", "Неправильний PIN. Перевір картку.");
    await db.authAttempt.deleteMany({ where: { id: { in: pending.map((p) => p.id) } } });
    return null;
  }

  app.get("/api/me", async (c) => {
    const a = await current(c);
    return a ? c.json(await view(a.id)) : err(c, 401, "no-attempt", "Увійди ще раз.");
  });

  app.put("/api/answer", async (c) => {
    // Спершу тіло запиту: якби читали його після перевірок, повільний запит дописав би відповідь уже по завершенні.
    const body = await c.req.json<{ questionId?: string; position?: number | null; text?: string | null; changedAt?: string }>().catch(() => ({}) as Record<string, never>);
    const a = await current(c);
    if (!a) return err(c, 401, "no-attempt", "Увійди ще раз.");
    if (notStarted(a.session)) return err(c, 403, "not-started", "Тест ще не почався.");
    if (a.status !== "in_progress" || a.session.status !== "open") return err(c, 403, "closed", "Тест уже здано.");
    const variant = JSON.parse(a.variant) as VariantItem[];
    const item = variant.find((v) => v.questionId === body.questionId);
    if (!item) return err(c, 400, "bad-question", "Такого питання в тебе немає.");
    // Годинник телефона може поспішати: час зміни не пізніший за час сервера.
    const client = body.changedAt ? new Date(body.changedAt) : now();
    if (Number.isNaN(client.getTime())) return err(c, 400, "bad-request", "Неправильний час.");
    const changedAt = client > now() ? now() : client;
    const position = item.order && Number.isInteger(body.position) && (body.position as number) >= 0 && (body.position as number) < item.order.length ? (body.position as number) : null;
    const text = item.order ? null : String(body.text ?? "").slice(0, 5000);
    const saved = await db.$transaction(
      async (tx) => {
        // Перша дія — запис: він бере блокування бази, тож здати чи закрити тест посеред збереження вже не можна.
        const { count } = await tx.attempt.updateMany({ where: { id: a.id, deviceId: a.deviceId, status: "in_progress" }, data: { deviceId: a.deviceId } });
        const s = await tx.session.findUniqueOrThrow({ where: { id: a.sessionId } });
        if (!count || s.status !== "open" || (s.endsAt && now() >= s.endsAt)) return "closed";
        const prev = await tx.answer.findUnique({ where: { attemptId_questionId: { attemptId: a.id, questionId: item.questionId } } });
        if (prev && prev.changedAt > changedAt) return "newer";
        await tx.answer.upsert({
          where: { attemptId_questionId: { attemptId: a.id, questionId: item.questionId } },
          create: { attemptId: a.id, questionId: item.questionId, position, text, changedAt },
          update: { position, text, changedAt },
        });
        return "ok";
      },
      { maxWait: 10_000, timeout: 10_000 },
    );
    if (saved === "closed") return err(c, 403, "closed", "Тест уже здано.");
    if (saved === "newer") return c.json({ ok: true, kept: "newer" });
    return c.json({ ok: true });
  });

  app.post("/api/submit", async (c) => {
    const a = await current(c);
    if (!a) return err(c, 401, "no-attempt", "Увійди ще раз.");
    if (notStarted(a.session)) return err(c, 403, "not-started", "Тест ще не почався.");
    await submitAttempt(db, a.id, now());
    return c.json(await view(a.id));
  });

  app.post("/api/event", async (c) => {
    const a = await current(c);
    if (!a) return c.json({ ok: false });
    const { type } = await c.req.json<{ type?: string }>().catch(() => ({}) as Record<string, never>);
    if (type === "blur") await db.attempt.update({ where: { id: a.id }, data: { tabSwitches: { increment: 1 } } });
    if (type === "paste") await db.attempt.update({ where: { id: a.id }, data: { pastes: { increment: 1 } } });
    return c.json({ ok: true });
  });

  return app;
}
