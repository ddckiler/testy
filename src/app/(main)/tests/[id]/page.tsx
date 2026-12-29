import Link from "next/link";
import { notFound } from "next/navigation";

import { DeleteForm } from "@/components/delete-form";
import { ReadySignal } from "@/components/ready-signal";
import { cx, Input } from "@/components/ui";
import { currentMoment } from "@/lib/clock";
import { lacksContext } from "@/lib/questions/clarity";
import { chunkSlides } from "@/lib/questions/chunks";
import { DIFFICULTY_LABEL, LEVEL_LABEL, type Difficulty, type Level } from "@/lib/questions/levels";
import { lessons as lessonsWord, questions as qWord } from "@/lib/plural";
import { copyTest, setQuestionStatus } from "@/server/actions/questions";
import { removeTest, renameTest } from "@/server/actions/tests";
import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";

import { GenerationLoader } from "./loader";
import { AddChoice, AddWritten, EditChoice, EditWritten } from "./question-forms";
import { StartSessionForm } from "./start-form";

const TABS = [
  { key: "all", label: "Усі" },
  { key: "1", label: "Згадати" },
  { key: "2", label: "Зрозуміти" },
  { key: "3", label: "Застосувати" },
  { key: "w", label: "✎ Письмові" },
] as const;

/** Тест: поки ШІ складає — маршрут по слайдах; потім банк питань і старт уроку. */
export default async function TestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ level?: string; edit?: string }> }) {
  const { id } = await params;
  const { level = "all", edit } = await searchParams;
  const teacher = await requireTeacher();
  const db = await getDb();
  const test = await db.test.findFirst({
    where: { id, teacherId: teacher.id },
    include: { presentation: { include: { slides: { orderBy: { n: "asc" }, select: { id: true, n: true, title: true, included: true, text: true, ocrText: true } } } }, sessions: { where: { status: "open" }, take: 1, select: { id: true } }, _count: { select: { sessions: true } }, questions: { orderBy: [{ level: "asc" }, { createdAt: "asc" }] } },
  });
  if (!test) notFound();
  const titles = new Map(test.presentation.slides.map((s) => [s.n, s.title]));
  const active = test.questions.filter((q) => q.status === "active");
  const editable = test.sessions.length === 0;
  const busy = test.status === "draft" || test.status === "generating";

  if (busy) {
    const job = await db.job.findFirst({ where: { kind: "generate", status: { in: ["queued", "running"] }, payload: { contains: JSON.stringify(test.id) } }, orderBy: { createdAt: "desc" } });
    const selection: string[] | undefined = job ? JSON.parse(job.payload).slideIds : undefined;
    const selected = test.presentation.slides.filter((s) => selection ? selection.includes(s.id) : s.included);
    const groups = chunkSlides(selected.map((s) => ({ n: s.n, text: [s.text, s.ocrText].filter(Boolean).join("\n") }))).map((g) => [g[0].n, g[g.length - 1].n] as [number, number]);
    const elapsedMinutes = job?.startedAt ? Math.max(0, Math.floor((currentMoment().getTime() - job.startedAt.getTime()) / 60_000)) : null;
    return (
      <div className="flex flex-col gap-5">
        <Crumbs title={test.title} />
        <ReadySignal id={test.id} title={test.title} busy />
        <GenerationLoader title={test.title} groups={groups.length ? groups : [[1, 1]]} done={test.progressDone} total={test.progressTotal} elapsedMinutes={elapsedMinutes} />
      </div>
    );
  }

  const classes = await db.class.findMany({ where: { teacherId: teacher.id, archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const count = (k: string) => (k === "all" ? active.length : k === "w" ? active.filter((q) => q.type === "written").length : active.filter((q) => q.type === "choice" && q.level === Number(k)).length);
  const shown = level === "all" ? active : level === "w" ? active.filter((q) => q.type === "written") : active.filter((q) => q.type === "choice" && q.level === Number(level));
  const number = new Map(active.map((q, i) => [q.id, String(i + 1).padStart(2, "0")]));
  const removed = test.questions.filter((q) => q.status === "removed");

  return (
    <div className="flex flex-col gap-5">
      <ReadySignal id={test.id} title={test.title} busy={false} failed={test.status === "failed"} />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Crumbs title={test.title} />
          <h1 className="display text-[40px] leading-none text-olive-dk">Банк питань</h1>
          <p className="mt-1 text-[15px] text-muted">
            {active.length} {qWord(active.length)} · кожному учню {test.choicePerPupil} з варіантами{test.writtenPerPupil ? ` і ${test.writtenPerPupil} письмов${test.writtenPerPupil === 1 ? "е" : "і"}` : ""} · {DIFFICULTY_LABEL[test.difficulty as Difficulty].toLowerCase()}
            {test.timeLimitMin ? ` · ${test.timeLimitMin} хв` : ""}
          </p>
          <p className="mt-1 text-sm text-muted">Якщо різних за змістом питань замало, учень отримає менше питань. Схожі питання в один варіант не додаємо.</p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <details className="group">
            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center rounded-lg border-[1.5px] border-khaki px-4 text-sm font-semibold text-olive-dk hover:bg-sand">✎ Перейменувати</summary>
            <form action={renameTest} className="mt-2 flex gap-2">
              <input type="hidden" name="testId" value={test.id} />
              <Input name="title" aria-label="Назва тесту" defaultValue={test.title} required maxLength={120} className="min-w-[220px]" />
              <button className="min-h-11 rounded-lg bg-olive px-4 text-sm font-semibold text-[#F2ECD9] hover:bg-olive-dk">Зберегти</button>
            </form>
          </details>
          <a href={`/tests/${test.id}/export`} className="inline-flex min-h-11 items-center rounded-lg border-[1.5px] border-khaki px-4 text-sm font-semibold text-olive-dk hover:bg-paper">
            Банк у файл
          </a>
          <DeleteForm
            action={removeTest}
            fields={{ testId: test.id }}
            question={`Видалити тест «${test.title}» з усіма питаннями (${test.questions.length})?${test._count.sessions ? ` Разом з ним зникнуть ${test._count.sessions} ${lessonsWord(test._count.sessions)} з оцінками.` : ""} Це не можна скасувати.`}
          />
        </div>
      </header>

      {test.status === "failed" && <p className="rounded-xl border-2 border-stamp/50 bg-stamp-soft/50 p-4 text-stamp">{test.error}</p>}

      {test.status === "ready" && (
        <div className="flex flex-wrap items-start gap-6">
          <div className="flex min-w-0 flex-[1_1_560px] flex-col gap-3">
            {active.some((q) => q.source !== "teacher") ? (
              <p role="note" className="flex gap-3 rounded-xl bg-signal-soft px-4 py-3 text-sm text-[#3D2F00]">
                <span aria-hidden="true">👁</span>
                <span>
                  <b>Перегляньте перед уроком кожне питання.</b> ШІ може помилитися у формулюванні або запропонувати два правильні варіанти. Невдале питання виправте чи приберіть — у нові варіанти воно не потрапить.
                </span>
              </p>
            ) : (
              <p role="note" className="rounded-xl bg-signal-soft px-4 py-3 text-sm text-[#3D2F00]">Додайте свої питання нижче: «Додати своє питання» — з варіантами, «Додати письмове питання» — зі зразком відповіді й критеріями. Варіанти перевіряє програма, письмові відповіді учнів — ШІ.</p>
            )}
            {test.shortfall > 0 && (
              <p className="rounded-xl border-[1.5px] border-signal bg-paper px-4 py-3 text-sm">
                Склалося {active.length} з {active.length + test.shortfall}: решта не пройшла перевірки. Для тесту досить, але сусіди частіше матимуть однакові питання.
              </p>
            )}
            <nav role="tablist" aria-label="Рівень питань" className="flex flex-wrap gap-2">
              {TABS.map((t) => (
                <Link
                  key={t.key}
                  role="tab"
                  aria-selected={level === t.key}
                  href={t.key === "all" ? `/tests/${test.id}` : `/tests/${test.id}?level=${t.key}`}
                  className={cx("inline-flex min-h-10 items-center rounded-lg px-3.5 font-mono text-[13px] font-semibold tracking-[0.06em]", level === t.key ? "bg-olive-dk text-sand" : "border-[1.5px] border-khaki text-olive-dk hover:bg-paper")}
                >
                  {t.label.toUpperCase()} · {count(t.key)}
                </Link>
              ))}
            </nav>
            {shown.map((q, i) => (
              <article id={`question-${q.id}`} key={q.id} className="flex animate-rise flex-col gap-3 rounded-[14px] border-[1.5px] border-khaki bg-paper/95 p-4" style={{ animationDelay: `${Math.min(i, 12) * 0.03}s` }}>
                <div className="flex items-start gap-3">
                  <span className="font-mono font-bold text-muted2">{number.get(q.id)}</span>
                  <h2 className="flex-1 text-[17px] leading-snug font-semibold">{q.text}</h2>
                  <span className="rounded-md bg-line/70 px-2 py-0.5 font-mono text-[10px] font-semibold tracking-[0.12em] text-olive-dk uppercase">{q.type === "written" ? "✎ Письмове" : LEVEL_LABEL[q.level as Level]}</span>
                </div>
                {lacksContext(q.text) && <p className="rounded-md bg-signal-soft px-3 py-2 text-sm">Учневі може бракувати контексту. Перевірте, чи в питанні названо об’єкт і наведено потрібні умови.</p>}
                {q.type === "choice" ? (
                  <ul className="grid gap-1.5 text-[15px] sm:grid-cols-2">
                    <li className="flex items-center gap-2 rounded-lg border-[1.5px] border-olive bg-olive/10 px-3 py-2 font-semibold text-ok">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="правильна">
                        <path d="m5 12.5 4.5 4.5L19 7.5" />
                      </svg>
                      {q.answer}
                    </li>
                    {(JSON.parse(q.distractors) as string[]).map((d) => (
                      <li key={d} className="rounded-lg border border-[#E2D8BC] bg-cream px-3 py-2">
                        {d}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="rounded-lg border border-[#E2D8BC] bg-cream px-3 py-2 text-[15px]">
                    <span className="font-semibold">Зразок:</span> {q.reference}
                    <ul className="mt-1 text-sm text-muted">
                      {(JSON.parse(q.criteria) as { text: string; points: number }[]).map((c) => (
                        <li key={c.text}>
                          • {c.text} — {c.points} б.
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-line pt-2.5">
                  <p className="text-sm text-[#3E4232]">
                    {q.source === "teacher" ? (
                      "Ваше питання"
                    ) : (
                      <>
                        Слайд {(JSON.parse(q.slides) as number[]).map((n) => [n, titles.get(n)].filter(Boolean).join(" · ")).join(", ")}: <span className="italic text-muted">«{q.quote}»</span>
                      </>
                    )}
                  </p>
                  <span className="flex w-full flex-wrap items-start gap-1.5">
                    {editable && q.type === "choice" && <EditChoice expanded={edit === q.id} q={{ id: q.id, text: q.text, answer: q.answer, distractors: JSON.parse(q.distractors) as string[], explanation: q.explanation }} />}
                    {editable && q.type === "written" && <EditWritten expanded={edit === q.id} q={{ id: q.id, level: q.level, text: q.text, reference: q.reference, criteria: JSON.parse(q.criteria) as { text: string; points: number }[] }} />}
                    {!editable && <form action={copyTest}>
                      <input type="hidden" name="testId" value={test.id} />
                      <input type="hidden" name="questionId" value={q.id} />
                      <button className="min-h-9 rounded-lg border border-khaki px-3 text-sm font-semibold text-olive-dk">Редагувати в копії</button>
                    </form>}
                    <form action={setQuestionStatus}>
                      <input type="hidden" name="questionId" value={q.id} />
                      <input type="hidden" name="status" value="removed" />
                      <button className="min-h-9 rounded-lg border-[1.5px] border-stamp/50 px-3 text-sm font-semibold text-stamp hover:bg-stamp-soft/60">✕ Прибрати</button>
                    </form>
                  </span>
                </div>
              </article>
            ))}
            <AddChoice testId={test.id} />
            {test._count.sessions === 0 && <AddWritten testId={test.id} />}
            {removed.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted">Прибрані питання ({removed.length})</summary>
                <ul className="mt-2 space-y-1.5">
                  {removed.map((q) => (
                    <li key={q.id} className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-khaki px-3 py-2">
                      <span className="text-muted line-through">{q.text}</span>
                      <form action={setQuestionStatus}>
                        <input type="hidden" name="questionId" value={q.id} />
                        <input type="hidden" name="status" value="active" />
                        <button className="font-semibold text-olive underline">Повернути</button>
                      </form>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {!editable && <p className="text-sm text-muted">Зараз іде урок. Правити цей банк можна після завершення уроку.</p>}
          </div>
          <aside className="flex min-w-0 flex-[1_1_280px] flex-col gap-3 lg:sticky lg:top-6 lg:max-w-[340px]">
            <section className="flex flex-col gap-3 rounded-[14px] bg-olive-dk p-5 text-sand">
              <h2 className="display text-[26px] leading-none">Урок</h2>
              <p className="text-sm text-pale">Кожен учень отримає свій набір з {test.choicePerPupil + test.writtenPerPupil} питань, у своєму порядку.</p>
              <StartSessionForm testId={test.id} classes={classes} />
            </section>
            <form action={copyTest} className="text-sm">
              <input type="hidden" name="testId" value={test.id} />
              <button className="text-olive underline">Скопіювати тест</button>
            </form>
          </aside>
        </div>
      )}
    </div>
  );
}

function Crumbs({ title }: { title: string }) {
  return (
    <div className="mb-1">
      <Link href="/tests" className="font-mono text-xs tracking-[0.12em] text-olive">
        ТЕСТИ
      </Link>
      <span className="font-mono text-xs text-muted2"> / {title.toUpperCase()}</span>
    </div>
  );
}
