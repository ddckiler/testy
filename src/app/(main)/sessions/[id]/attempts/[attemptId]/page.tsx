import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { cx } from "@/components/ui";
import type { CriterionResult } from "@/lib/grading/grade";
import { pupilLabels } from "@/lib/pupil-labels";
import type { VariantItem } from "@/lib/variants/build";
import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";

import { PointsForm } from "./points-form";

const VERDICT = { так: "bg-olive text-[#F2ECD9]", частково: "bg-signal-soft text-brown", ні: "bg-stamp-soft text-stamp" } as const;
const n2 = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

/** Підсвічує в тексті учня уривки, якими ШІ підтвердив критерії. */
function highlight(text: string, evidence: string[]): ReactNode[] {
  const low = text.toLowerCase();
  const ranges: [number, number][] = [];
  for (const e of evidence) {
    const at = e.trim() ? low.indexOf(e.trim().toLowerCase()) : -1;
    if (at >= 0 && !ranges.some(([a, b]) => at < b && at + e.trim().length > a)) ranges.push([at, at + e.trim().length]);
  }
  ranges.sort((x, y) => x[0] - y[0]);
  const out: ReactNode[] = [];
  let pos = 0;
  for (const [a, b] of ranges) {
    if (a > pos) out.push(text.slice(pos, a));
    out.push(
      <mark key={a} className="rounded bg-signal-soft px-0.5 text-ink shadow-[inset_0_-2px_0_#E3B23C]">
        {text.slice(a, b)}
      </mark>,
    );
    pos = b;
  }
  if (pos < text.length) out.push(text.slice(pos));
  return out;
}

/** Робота учня; письмові — як у макеті «Перевірка письмових»: уривки, висновки ШІ, ваші бали. */
export default async function AttemptPage({ params }: { params: Promise<{ id: string; attemptId: string }> }) {
  const { id, attemptId } = await params;
  const teacher = await requireTeacher();
  const db = await getDb();
  const session = await db.session.findFirst({
    where: { id, test: { teacherId: teacher.id } },
    include: { test: true, class: true, attempts: { include: { pupil: true, answers: { select: { flags: true, teacherPoints: true, gradedBy: true } } }, orderBy: { pupil: { position: "asc" } } } },
  });
  const a = session && (await db.attempt.findFirst({ where: { id: attemptId, sessionId: id }, include: { pupil: true, answers: true } }));
  if (!session || !a) notFound();
  const variant = JSON.parse(a.variant) as VariantItem[];
  const questions = new Map((await db.question.findMany({ where: { id: { in: variant.map((v) => v.questionId) } } })).map((q) => [q.id, q]));
  const answers = new Map(a.answers.map((x) => [x.questionId, x]));
  const labels = new Map(pupilLabels(session.attempts.map((x) => x.pupil)).map((p) => [p.id, p.label]));
  const needs = (x: (typeof session.attempts)[number]) => x.answers.filter((y) => y.teacherPoints === null && (y.gradedBy === "held" || y.flags !== "[]")).length;
  const queue = session.attempts.filter((x) => needs(x) > 0);
  const rest = session.attempts.filter((x) => needs(x) === 0 && x.grade12 !== null);
  const at = queue.findIndex((x) => x.id === a.id);
  const next = queue.length ? queue[(at + 1) % queue.length] : null;
  const day = `${String(session.openedAt.getDate()).padStart(2, "0")}.${String(session.openedAt.getMonth() + 1).padStart(2, "0")}`;
  const written = variant.filter((v) => questions.get(v.questionId)?.type === "written");
  const choice = variant.filter((v) => questions.get(v.questionId)?.type === "choice");

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href={`/sessions/${id}`} className="font-mono text-xs tracking-[0.12em] text-olive">
            ◂ {session.test.title.toUpperCase()} · {session.class.name} · {day}
          </Link>
          <h1 className="display mt-1 text-[40px] leading-none text-olive-dk">{labels.get(a.pupil.id) ?? a.pupil.fullName}</h1>
          {(a.tabSwitches > 0 || a.pastes > 0) && (
            <p className="mt-1 text-sm text-brown">
              Виходив з тесту: {a.tabSwitches} · вставляв текст: {a.pastes}
            </p>
          )}
        </div>
        <div className="flex items-center gap-4">
          {queue.length > 0 && next && next.id !== a.id && (
            <span className="font-mono text-[13px] tracking-[0.1em]">
              {at >= 0 ? `${at + 1} З ${queue.length}` : `ПЕРЕВІРИТИ ${queue.length}`} ·{" "}
              <Link href={`/sessions/${id}/attempts/${next.id}`} className="text-olive underline">
                НАСТУПНА ▸
              </Link>
            </span>
          )}
          {a.grade12 !== null ? (
            <span data-testid="grade" className="display inline-flex h-14 min-w-14 -rotate-6 animate-stamp items-center justify-center rounded-lg border-[3px] border-stamp px-2 text-4xl text-stamp">
              {a.grade12}
            </span>
          ) : (
            <span className="rounded-md bg-signal-soft px-2 py-1 font-mono text-xs font-semibold tracking-[0.1em] text-brown">ЩЕ ПЕРЕВІРЯЄТЬСЯ</span>
          )}
        </div>
      </header>

      <div className="flex flex-wrap items-start gap-5">
        <aside aria-label="Черга перевірки" className="flex max-w-[280px] flex-[1_1_230px] flex-col gap-2">
          {queue.length > 0 && <div className="kicker text-stamp">Перевірте · {queue.length}</div>}
          {queue.map((x) => (
            <Link
              key={x.id}
              href={`/sessions/${id}/attempts/${x.id}`}
              aria-current={x.id === a.id ? "true" : undefined}
              className={cx("flex flex-col gap-0.5 rounded-[10px] border-[1.5px] px-3 py-2.5", x.id === a.id ? "border-olive-dk bg-olive-dk text-sand" : "border-signal bg-signal-soft/60 hover:bg-signal-soft")}
            >
              <strong>{labels.get(x.pupil.id)}</strong>
              <span className={cx("font-mono text-[10px] tracking-[0.12em]", x.id === a.id ? "text-pale" : "text-brown")}>ПОЗНАЧКА ШІ · {needs(x)}</span>
            </Link>
          ))}
          <div className="kicker mt-2">Перевірено · {rest.length}</div>
          {rest.map((x) => (
            <Link key={x.id} href={`/sessions/${id}/attempts/${x.id}`} aria-current={x.id === a.id ? "true" : undefined} className={cx("flex justify-between rounded-lg px-3 py-1.5 text-sm", x.id === a.id ? "bg-olive-dk text-sand" : "hover:bg-paper")}>
              <span>{labels.get(x.pupil.id)}</span>
              <span className="font-mono text-ok">{x.grade12}</span>
            </Link>
          ))}
        </aside>

        <section className="flex min-w-0 flex-[3_1_480px] flex-col gap-5">
          {written.map((item) => {
            const q = questions.get(item.questionId)!;
            const ans = answers.get(q.id);
            const criteria = JSON.parse(ans?.verdicts ?? "[]") as CriterionResult[];
            const flags = JSON.parse(ans?.flags ?? "[]") as string[];
            const aiPoints = ans?.points ?? (criteria.length ? criteria.reduce((s, c) => s + c.points, 0) : null);
            const text = ans?.text?.trim() ?? "";
            return (
              <article key={q.id} className="flex flex-col gap-3.5">
                <div className="rounded-[12px] bg-olive-dk px-5 py-4 text-sand">
                  <div className="font-mono text-[11px] tracking-[0.16em] text-moss">
                    ✎ ПИТАННЯ {variant.indexOf(item) + 1} · {n2(q.maxPoints)} {q.maxPoints === 1 ? "БАЛ" : "БАЛИ"}
                  </div>
                  <h2 className="mt-1.5 text-lg leading-snug font-semibold">{q.text}</h2>
                </div>
                <div className="relative rounded-[12px] border-[1.5px] border-khaki bg-cream px-5 py-4">
                  <div className="kicker">Відповідь учня</div>
                  <blockquote className="mt-2 text-lg leading-relaxed whitespace-pre-line">{text ? highlight(text, criteria.map((c) => c.evidence)) : "— без відповіді"}</blockquote>
                  {ans?.gradedBy === "teacher" && (
                    <span aria-hidden="true" className="display absolute top-3 right-4 -rotate-6 rounded-md border-2 border-ok px-2 text-sm text-ok">
                      ПЕРЕВІРЕНО ВЧИТЕЛЕМ
                    </span>
                  )}
                </div>
                {criteria.length > 0 && (
                  <div className="flex flex-col gap-2.5">
                    {criteria.map((c) => (
                      <div key={c.criterion} className="flex gap-3 rounded-[10px] border-[1.5px] border-khaki bg-paper px-4 py-3">
                        <span aria-hidden="true" className={cx("mt-1 h-3 w-3 flex-none rounded-full", c.verdict === "так" ? "bg-olive" : c.verdict === "частково" ? "bg-signal" : "bg-stamp")} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
                            <strong>{c.criterion}</strong>
                            <span className={cx("rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tracking-[0.1em] uppercase", VERDICT[c.verdict])}>{c.verdict}</span>
                            <span className="font-mono text-xs text-muted">
                              {n2(c.points)} з {n2(c.max)}
                            </span>
                          </div>
                          {(c.comment || c.evidence) && (
                            <div className="mt-1 text-sm text-[#3E4232]">
                              ШІ: {c.evidence && `«${c.evidence}»`}
                              {c.evidence && c.comment && " — "}
                              {c.comment}
                              {!c.verified && c.verdict !== "ні" && <span className="text-brown"> · уривка у відповіді немає</span>}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {flags.length > 0 && ans?.teacherPoints === null && (
                  <p className="rounded-lg border-[1.5px] border-signal bg-signal-soft px-4 py-2.5 text-sm text-[#3D2F00]">
                    <b>Перевірте:</b> {flags.join("; ")}
                  </p>
                )}
                {ans && <PointsForm answerId={ans.id} max={q.maxPoints} ai={aiPoints} value={ans.teacherPoints ?? ans.points} byTeacher={ans.gradedBy === "teacher"} />}
              </article>
            );
          })}

          {choice.length > 0 && (
            <details open={written.length === 0} className="rounded-[12px] border-[1.5px] border-khaki bg-paper">
              <summary className="cursor-pointer px-5 py-3 font-semibold">
                Питання з варіантами · {choice.filter((v) => (answers.get(v.questionId)?.points ?? 0) > 0).length} з {choice.length} правильно
              </summary>
              <ol className="flex flex-col gap-1.5 px-5 pb-4">
                {choice.map((item) => {
                  const q = questions.get(item.questionId)!;
                  const ans = answers.get(q.id);
                  const options = [q.answer, ...(JSON.parse(q.distractors) as string[])];
                  const chosen = ans?.position !== null && ans?.position !== undefined ? options[item.order![ans.position]] : null;
                  const right = chosen === q.answer;
                  return (
                    <li key={q.id} className="flex gap-3 border-t border-dashed border-line pt-2">
                      <span className={cx("mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full text-sm font-bold", right ? "bg-olive text-[#F2ECD9]" : "bg-stamp-soft text-stamp")}>{right ? "✓" : "✕"}</span>
                      <div>
                        <div className="font-semibold">
                          {variant.indexOf(item) + 1}. {q.text}
                        </div>
                        <div className={cx("text-sm", right ? "text-ok" : "text-stamp")}>{chosen ?? "— без відповіді"}</div>
                        {!right && <div className="text-sm text-muted">Правильно: {q.answer}</div>}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </details>
          )}
        </section>
      </div>
    </div>
  );
}
