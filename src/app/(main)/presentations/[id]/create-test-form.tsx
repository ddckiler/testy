"use client";

import { useActionState, useState } from "react";

import { SubmitButton } from "@/components/client";
import { Button, cx, ErrorText, Input } from "@/components/ui";
import { DIFFICULTY_LABEL, DIFFICULTY_MIX, type Difficulty } from "@/lib/questions/levels";
import { approx, bankMinutes, type SystemCheck } from "@/lib/system/estimate";
import { createTest } from "@/server/actions/tests";

const LEVELS = ["згадати факт", "пояснити", "застосувати"];
const COLORS = ["#B7B48C", "#4E5B31", "#22261B"];

function Stepper({ id, name, label, min, max, value, onChange }: { id: string; name: string; label: string; min: number; max: number; value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <span className="inline-flex items-center overflow-hidden rounded-lg border-[1.5px] border-khaki bg-cream">
        <button type="button" aria-label="Менше" onClick={() => onChange(Math.max(min, value - 1))} className="h-10 w-9 text-lg hover:bg-sand">
          −
        </button>
        <Input id={id} name={name} type="number" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-10 w-14 rounded-none border-0 bg-transparent px-0 text-center font-mono font-semibold [appearance:textfield]" />
        <button type="button" aria-label="Більше" onClick={() => onChange(Math.min(max, value + 1))} className="h-10 w-9 text-lg hover:bg-sand">
          +
        </button>
      </span>
    </div>
  );
}

/** «Скласти тест»: складність — суміш рівнів, кількість питань на учня, час; скільки триватиме — з оцінки системи. */
export function CreateTestForm({ presentationId, title, disabled, check }: { presentationId: string; title: string; disabled: boolean; check: SystemCheck | null }) {
  const [state, action] = useActionState(createTest, null);
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [choice, setChoice] = useState(10);
  const [written, setWritten] = useState(0);
  const mix = DIFFICULTY_MIX[difficulty];
  const bank = Math.ceil(3.3 * choice);
  return (
    <form action={action} className="flex flex-col gap-4">
      <h2 className="display text-[26px] leading-none text-olive-dk">Скласти тест</h2>
      <input type="hidden" name="presentationId" value={presentationId} />
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold text-olive-dk">Назва</span>
        <Input id="title" name="title" defaultValue={title} maxLength={120} />
      </label>
      <fieldset className="flex flex-col gap-2.5">
        <legend className="mb-2 text-[15px] font-semibold">Складність</legend>
        <div className="grid grid-cols-3 overflow-hidden rounded-lg border-[1.5px] border-olive-dk">
          {(["easy", "medium", "hard"] as Difficulty[]).map((d) => (
            <label key={d} className={cx("relative flex min-h-11 cursor-pointer items-center justify-center text-sm font-semibold", d === difficulty ? "bg-olive-dk text-sand" : "bg-cream text-olive-dk hover:bg-sand")}>
              <input type="radio" name="difficulty" value={d} checked={d === difficulty} onChange={() => setDifficulty(d)} className="absolute opacity-0" />
              {DIFFICULTY_LABEL[d]}
            </label>
          ))}
        </div>
        <div aria-hidden="true" className="flex h-3 overflow-hidden rounded-full">
          {mix.map((m, i) => (
            <span key={i} className="transition-all duration-500" style={{ flex: Math.round(m * 100), background: COLORS[i] }} />
          ))}
        </div>
        <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-[13px] text-[#3E4232]">
          {mix.map((m, i) => (
            <span key={i} style={{ color: i === 0 ? "#3E4232" : COLORS[i] }}>
              ■ {Math.round(m * 100)}% {LEVELS[i]}
            </span>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-col gap-2.5">
        <Stepper id="choicePerPupil" name="choicePerPupil" label="Питань з варіантами" min={3} max={40} value={choice} onChange={setChoice} />
        <Stepper id="writtenPerPupil" name="writtenPerPupil" label="Письмових питань" min={0} max={40} value={written} onChange={setWritten} />
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="timeLimitMin" className="font-semibold">
            Час на тест, хв
          </label>
          <Input id="timeLimitMin" name="timeLimitMin" type="number" min={5} max={180} placeholder="без ліміту" className="w-32 text-center" />
        </div>
      </div>
      <p className="rounded-lg bg-signal-soft px-3 py-2.5 text-sm text-[#3D2F00]">
        ШІ складе <b>≈{bank} питань з варіантами{written ? ` і ${Math.ceil(2 * written)} письмових` : ""}</b> — кожен учень отримає свій набір, у сусідів питання різні. Порожній час — без ліміту, закриєте самі.
        {check && (
          <>
            {" "}
            На цьому комп’ютері це займе <b data-testid="bank-estimate">{approx(bankMinutes(check, choice, written))}</b>.
          </>
        )}
      </p>
      <ErrorText>{state?.error}</ErrorText>
      {disabled ? (
        <p className="text-sm text-muted">Позначте хоча б один слайд.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton pending="Створюю…">СКЛАСТИ ПИТАННЯ ▸</SubmitButton>
          {/* Скласти самому: тест без ШІ, питання з варіантами й письмові додаєте в банку; письмові відповіді перевіряє ШІ. */}
          <Button type="submit" name="mode" value="manual" variant="secondary">
            СКЛАСТИ САМОМУ
          </Button>
        </div>
      )}
    </form>
  );
}
