"use client";

import { useState } from "react";

import { SubmitButton } from "@/components/client";
import { setAnswerPoints } from "@/server/actions/tests";

const n2 = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

/** Бали за письмову відповідь: −/+ по половині бала, «Підтвердити» — і відповідь стає прикладом для ШІ. */
export function PointsForm({ answerId, max, ai, value, byTeacher }: { answerId: string; max: number; ai: number | null; value: number | null; byTeacher: boolean }) {
  const [points, setPoints] = useState<number>(value ?? ai ?? 0);
  const step = (d: number) => setPoints((p) => Math.max(0, Math.min(max, Math.round((p + d) * 2) / 2)));
  return (
    <>
      <form action={setAnswerPoints} className="flex flex-wrap items-center gap-3 rounded-[12px] bg-olive-dk px-5 py-3.5 text-sand">
        <input type="hidden" name="answerId" value={answerId} />
        {ai !== null && (
          <span className="font-mono text-xs tracking-[0.12em] text-moss">
            ШІ ПРОПОНУЄ{" "}
            <b className="text-lg text-sand">
              {n2(ai)} З {n2(max)}
            </b>
          </span>
        )}
        <label htmlFor={`p-${answerId}`} className="ml-auto font-mono text-xs tracking-[0.12em] text-pale">
          Бали
        </label>
        <span className="inline-flex items-center overflow-hidden rounded-lg border-[1.5px] border-sand/40">
          <button type="button" aria-label="Менше" onClick={() => step(-0.5)} className="h-11 w-10 text-xl hover:bg-white/10">
            −
          </button>
          <input
            id={`p-${answerId}`}
            name="points"
            type="number"
            required
            step={0.5}
            min={0}
            max={max}
            value={points}
            onChange={(e) => setPoints(Number(e.target.value))}
            className="h-11 w-16 bg-transparent text-center font-mono text-lg font-semibold text-sand outline-none [appearance:textfield]"
          />
          <button type="button" aria-label="Більше" onClick={() => step(0.5)} className="h-11 w-10 text-xl hover:bg-white/10">
            +
          </button>
        </span>
        <span className="font-mono text-sm text-pale">з {n2(max)}</span>
        <SubmitButton variant="signal">{byTeacher ? "Змінити" : "Підтвердити"}</SubmitButton>
        {byTeacher && <span className="text-sm text-pale">оцінено вчителем</span>}
      </form>
      <p className="-mt-1.5 text-[13px] text-muted">Ваше рішення стане прикладом для ШІ: наступні схожі відповіді він оцінить так само.</p>
    </>
  );
}
