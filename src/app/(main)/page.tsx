import Link from "next/link";

import { Counter } from "@/components/fx";
import { icons } from "@/components/icons";
import { cx } from "@/components/ui";
import { pupils as pupilsWord } from "@/lib/plural";
import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";

const WEEKDAYS = ["неділя", "понеділок", "вівторок", "середа", "четвер", "п’ятниця", "субота"];
const dm = (d: Date) => `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}`;

export default async function Home() {
  const teacher = await requireTeacher();
  const db = await getDb();
  const [classes, presentations, tests, sessionsCount, open, review] = await Promise.all([
    db.class.findMany({ where: { teacherId: teacher.id, archivedAt: null }, include: { _count: { select: { pupils: { where: { removedAt: null } } } } }, orderBy: { createdAt: "asc" } }),
    db.presentation.count({ where: { teacherId: teacher.id } }),
    db.test.findMany({ where: { teacherId: teacher.id }, orderBy: { createdAt: "desc" }, take: 6, include: { _count: { select: { questions: { where: { status: "active" } } } }, sessions: { orderBy: { openedAt: "desc" }, take: 1, include: { class: true, attempts: { select: { status: true, grade12: true } } } } } }),
    db.session.count({ where: { test: { teacherId: teacher.id } } }),
    db.session.findFirst({ where: { status: "open", test: { teacherId: teacher.id } }, include: { test: true, class: true }, orderBy: { openedAt: "desc" } }),
    db.answer.findMany({ where: { teacherPoints: null, OR: [{ gradedBy: "held" }, { flags: { not: "[]" } }], attempt: { session: { test: { teacherId: teacher.id } } } }, select: { attempt: { select: { sessionId: true } } } }),
  ]);
  const now = new Date();
  const ready = tests.find((t) => t.status === "ready");
  const steps = [
    { done: classes.length > 0, href: "/classes", title: "Назвіть клас", text: "Хоч би «7-Б» — учні впишуть себе самі." },
    { done: presentations > 0, href: "/presentations", title: "Киньте презентацію", text: "PowerPoint, PDF чи Word з уроку." },
    { done: tests.some((t) => t.status === "ready"), href: "/presentations", title: "Складіть тест", text: "Складність — і ШІ складе питання." },
    { done: sessionsCount > 0, href: ready ? `/tests/${ready.id}` : "/tests", title: "Проведіть урок", text: "Збір, «Почати тест для всіх», оцінки самі." },
  ];
  const passed = steps.filter((s) => s.done).length;
  const current = steps.findIndex((s) => !s.done);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="kicker text-[12px]">
            {WEEKDAYS[now.getDay()]} · {dm(now)}
            {classes.length ? ` · ${classes.map((c) => c.name).join(", ")}` : ""}
          </div>
          <h1 className="display mt-1 text-[40px] leading-none text-olive-dk">Добрий день, {teacher.name}</h1>
        </div>
        <Link href="/presentations" className="inline-flex min-h-12 items-center gap-2.5 rounded-[10px] border-2 border-dashed border-olive px-5 font-semibold text-olive-dk hover:bg-paper">
          {icons.upload}
          Кинути презентацію
        </Link>
      </header>

      <div className="flex flex-wrap gap-4">
        <section
          data-tour="next-lesson"
          aria-labelledby="next"
          className="topo relative flex min-w-0 flex-[2_1_440px] items-center gap-6 overflow-hidden rounded-[14px] bg-olive-dk p-6 text-sand"
          style={{ backgroundImage: "repeating-radial-gradient(ellipse 60% 50% at 90% 50%, transparent 0 22px, rgba(237,230,211,0.06) 22px 23px)" }}
        >
          <span aria-hidden="true" className="radar-bg relative h-[110px] w-[110px] flex-none overflow-hidden rounded-full border-4 border-olive">
            <span className="radar-sweep absolute inset-0 animate-sweep rounded-full" />
            <span className="absolute top-1/2 left-1/2 h-px w-full -translate-x-1/2 bg-sand/20" />
            <span className="absolute top-1/2 left-1/2 h-full w-px -translate-y-1/2 bg-sand/20" />
            <span className="absolute top-1/2 left-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-signal" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div id="next" className="font-mono text-[11px] tracking-[0.18em] text-moss">
              {open ? "ІДЕ УРОК" : "НАСТУПНИЙ УРОК"}
            </div>
            <div className="display text-[26px] leading-tight">{open ? `${open.test.title} · ${open.class.name}` : ready ? ready.title : "Тест ще не складено"}</div>
            <div className="text-sm text-pale">
              {open
                ? open.startsAt
                  ? "Тест іде — дивіться радар прогресу."
                  : "Учні збираються — радар і кнопка «Почати для всіх»."
                : ready
                  ? `${ready._count.questions} питань готові${ready.timeLimitMin ? ` · ${ready.timeLimitMin} хвилин` : ""}`
                  : "Киньте презентацію — ШІ складе питання."}
            </div>
          </div>
          <Link
            href={open ? `/sessions/${open.id}` : ready ? `/tests/${ready.id}` : "/presentations"}
            className="inline-flex min-h-14 flex-none animate-ready items-center rounded-[10px] bg-signal px-5 font-bold tracking-[0.06em] text-ink"
          >
            {open ? "▶ ДО УРОКУ" : ready ? "▶ ПОЧАТИ ЗБІР" : "▶ ПОЧАТИ"}
          </Link>
        </section>
        <Link
          href={review.length ? `/sessions/${review[0].attempt.sessionId}` : "/tests"}
          data-tour="waiting"
          className="relative flex min-w-0 flex-[1_1_240px] flex-col gap-2 rounded-[14px] border-[1.5px] border-khaki bg-paper/95 p-5 hover:border-olive"
        >
          <span className="kicker">Чекають на вас</span>
          <span className="flex items-baseline gap-2.5">
            <span className="display text-[44px] leading-none text-olive-dk">
              <Counter value={review.length} from={0} />
            </span>
            <span className="text-[15px]">{review.length === 1 ? "письмова відповідь" : review.length >= 2 && review.length <= 4 ? "письмові відповіді" : "письмових відповідей"} — перевірте</span>
          </span>
          {review.length > 0 && (
            <span aria-hidden="true" className="display absolute top-4 right-4 -rotate-6 rounded-md border-2 border-stamp px-2 text-sm text-stamp">
              ПЕРЕВІРТЕ
            </span>
          )}
        </Link>
      </div>

      {passed < steps.length && (
        <section aria-labelledby="route" className="rounded-[14px] border-[1.5px] border-khaki bg-paper/95 p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="route" className="display text-[22px] text-olive-dk">
              Маршрут новачка
            </h2>
            <span className="font-mono text-[13px] tracking-[0.12em] text-muted">
              ПРОЙДЕНО {passed} З {steps.length}
            </span>
          </div>
          <div className="relative mt-5">
            <svg aria-hidden="true" width="100%" height="24" viewBox="0 0 1000 24" preserveAspectRatio="none" className="absolute top-2 right-0 left-0">
              <path d={`M60 12H${60 + (880 * Math.max(0, passed - 0.5)) / (steps.length - 1)}`} stroke="#4E5B31" strokeWidth="4" strokeLinecap="round" />
              <path d={`M${60 + (880 * Math.max(0, passed - 0.5)) / (steps.length - 1)} 12H940`} stroke="#9C9273" strokeWidth="3" strokeDasharray="10 8" strokeLinecap="round" className="animate-march" />
            </svg>
            <ol className="relative grid grid-cols-4 gap-4">
              {steps.map((s, i) => (
                <li key={s.title} aria-current={i === current ? "step" : undefined}>
                  <Link href={s.href} className="flex flex-col items-start gap-1.5">
                    <span
                      aria-hidden="true"
                      className={cx(
                        "relative inline-flex h-10 w-10 items-center justify-center rounded-full border-[3px] font-mono font-bold",
                        s.done ? "border-olive-dk bg-olive text-[#F2ECD9]" : i === current ? "border-brown bg-signal text-ink" : "border-khaki-dk bg-paper text-muted",
                      )}
                    >
                      {i === current && <span className="absolute inset-0 animate-ping-slow rounded-full border-2 border-signal" />}
                      {s.done ? icons.check : i + 1}
                    </span>
                    <span className={cx("font-mono text-[11px] tracking-[0.16em]", i === current ? "text-brown" : "text-muted")}>
                      ТОЧКА {i + 1}
                      {i === current ? " · ЗАРАЗ" : s.done ? " · ✓" : ""}
                    </span>
                    <strong>{s.title}</strong>
                    <span className="text-sm text-muted">{s.text}</span>
                  </Link>
                </li>
              ))}
            </ol>
          </div>
        </section>
      )}

      <section aria-labelledby="log" className="flex flex-col gap-2.5">
        <h2 id="log" className="display text-[22px] text-olive-dk">
          Журнал тестів
        </h2>
        {tests.length === 0 ? (
          <p className="rounded-[12px] border-[1.5px] border-dashed border-khaki-dk p-6 text-muted">Тут з’являться ваші тести й оцінки класів.</p>
        ) : (
          <div className="overflow-hidden rounded-[12px] border-[1.5px] border-khaki bg-paper">
            {tests.map((t, i) => {
              const s = t.sessions[0];
              const graded = s ? s.attempts.filter((a) => a.grade12 !== null) : [];
              const avg = graded.length ? graded.reduce((n, a) => n + (a.grade12 ?? 0), 0) / graded.length : null;
              const pct = t.progressTotal ? Math.round((t.progressDone / t.progressTotal) * 12) : 0;
              return (
                <div key={t.id} className={cx("flex flex-wrap items-center gap-4 px-5 py-3.5", i > 0 && "border-t border-dashed border-line")}>
                  <span className="font-mono text-xs text-muted2">{dm(s?.openedAt ?? t.createdAt)}</span>
                  <div className="min-w-0 flex-[1_1_240px]">
                    <div className="font-semibold">{t.title}</div>
                    <div className="text-sm text-muted">
                      {t.status === "generating" || t.status === "draft"
                        ? `ШІ складає · ${t.progressDone} з ${t.progressTotal || "…"}`
                        : t.status === "failed"
                          ? "Не вдалося скласти"
                          : s
                            ? `${s.class.name} · ${graded.length} з ${s.attempts.length} ${pupilsWord(s.attempts.length)} здали`
                            : `${t._count.questions} питань · ще не проводили`}
                    </div>
                  </div>
                  {(t.status === "generating" || t.status === "draft") && (
                    <span aria-hidden="true" className="inline-grid w-24 grid-cols-12 gap-0.5">
                      {Array.from({ length: 12 }, (_, k) => (
                        <span key={k} className={cx("h-2.5", k < pct ? "bg-signal" : "bg-line")} />
                      ))}
                    </span>
                  )}
                  {avg !== null && (
                    <span className="inline-flex items-center gap-2 text-sm text-muted">
                      середня <span className="display -rotate-6 rounded-md border-2 border-stamp px-1.5 text-lg text-stamp">{avg.toFixed(1).replace(".", ",")}</span>
                    </span>
                  )}
                  <Link href={s ? `/sessions/${s.id}` : `/tests/${t.id}`} className="font-mono text-[12px] tracking-[0.1em] text-olive underline">
                    ДИВИТИСЯ
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
