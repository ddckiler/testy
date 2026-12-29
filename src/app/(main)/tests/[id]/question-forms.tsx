"use client";

import { useActionState, useState } from "react";

import { SubmitButton } from "@/components/client";
import { ErrorText, Input, Select, Textarea } from "@/components/ui";
import { addChoice, addWritten, updateChoice, updateWritten, type QuestionState } from "@/server/actions/questions";

/** React скидає неконтрольовану форму після дії навіть з помилкою валідації.
 * Повертаємо введене як нові defaultValue; після успіху форма очищується. */
function useQuestionAction(action: typeof addChoice) {
  return useActionState<QuestionState, FormData>(async (previous, data) => {
    const result = await action(previous, data);
    if (!result?.error) return result;
    const values: Record<string, string> = {};
    for (const [name, value] of data.entries()) if (typeof value === "string") values[name] = value;
    return { ...result, values };
  }, null);
}

type Choice = { id: string; text: string; answer: string; distractors: string[]; explanation: string };
type Written = { id: string; level: number; text: string; reference: string; criteria: { text: string; points: number }[] };

function ChoiceFields({ q, values }: { q?: Choice; values?: Record<string, string> }) {
  return (
    <div className="space-y-2 text-sm">
      <Textarea name="text" aria-label="Питання" rows={2} defaultValue={values?.text ?? q?.text} placeholder="Питання" required />
      <Input name="answer" aria-label="Правильна відповідь" defaultValue={values?.answer ?? q?.answer} placeholder="Правильна відповідь" required />
      {[0, 1, 2].map((i) => (
        <Input key={i} name={`d${i + 1}`} aria-label={`Неправильна відповідь ${i + 1}`} defaultValue={values?.[`d${i + 1}`] ?? q?.distractors[i]} placeholder={`Неправильна відповідь ${i + 1}`} required />
      ))}
      <Input name="explanation" aria-label="Пояснення" defaultValue={values?.explanation ?? q?.explanation} placeholder="Пояснення (необов'язково)" />
    </div>
  );
}

export function EditChoice({ q, expanded }: { q: Choice; expanded?: boolean }) {
  const [state, action] = useQuestionAction(updateChoice);
  return (
    <details open={expanded || undefined} className="group min-w-0 open:w-full">
      <summary className="inline-flex min-h-9 cursor-pointer list-none items-center rounded-lg border-[1.5px] border-khaki px-3 text-sm font-semibold text-olive-dk hover:bg-sand">✎ Виправити</summary>
      <form action={action} className="mt-2 space-y-2">
        <input type="hidden" name="questionId" value={q.id} />
        <ChoiceFields q={q} values={state?.values} />
        <ErrorText>{state?.error}</ErrorText>
        {state?.ok && <p className="text-sm text-ok">{state.ok}</p>}
        <SubmitButton variant="secondary">Зберегти</SubmitButton>
      </form>
    </details>
  );
}

export function AddChoice({ testId }: { testId: string }) {
  const [state, action] = useQuestionAction(addChoice);
  return (
    <details className="rounded-[14px] border-[1.5px] border-dashed border-khaki-dk p-4">
      <summary className="cursor-pointer font-semibold">Додати своє питання</summary>
      <form action={action} className="mt-3 space-y-2">
        <input type="hidden" name="testId" value={testId} />
        <Select name="level" aria-label="Рівень питання" defaultValue={state?.values?.level ?? "1"} className="text-sm">
          <option value="1">Рівень: згадати</option>
          <option value="2">Рівень: зрозуміти</option>
          <option value="3">Рівень: застосувати</option>
        </Select>
        <ChoiceFields values={state?.values} />
        <ErrorText>{state?.error}</ErrorText>
        {state?.ok && <p className="text-sm text-ok">{state.ok}</p>}
        <SubmitButton>Додати</SubmitButton>
      </form>
    </details>
  );
}

export function AddWritten({ testId }: { testId: string }) {
  const [state, action] = useQuestionAction(addWritten);
  return (
    <details className="rounded-[14px] border-[1.5px] border-dashed border-khaki-dk p-4">
      <summary className="cursor-pointer font-semibold">Додати письмове питання</summary>
      <form action={action} className="mt-3 space-y-2 text-sm">
        <input type="hidden" name="testId" value={testId} />
        <Select name="level" aria-label="Рівень письмового питання" defaultValue={state?.values?.level ?? "2"}>
          <option value="1">Рівень: згадати</option><option value="2">Рівень: зрозуміти</option><option value="3">Рівень: застосувати</option>
        </Select>
        <Textarea name="text" defaultValue={state?.values?.text} aria-label="Текст письмового питання" placeholder="Питання" required rows={2} />
        <Textarea name="reference" defaultValue={state?.values?.reference} aria-label="Зразкова відповідь" placeholder="Зразкова відповідь" required rows={3} />
        <p>Що має бути у відповіді та скільки за це балів. Достатньо одного критерію.</p>
        {[1, 2, 3].map((i) => <div key={i} className="flex gap-2">
          <Input name={`criterion${i}`} defaultValue={state?.values?.[`criterion${i}`]} aria-label={`Критерій ${i}`} placeholder={`Критерій ${i}${i > 1 ? " (необов’язково)" : ""}`} required={i === 1} />
          <Input name={`points${i}`} aria-label={`Бали за критерій ${i}`} type="number" min="0.5" max="5" step="0.5" defaultValue={state?.values?.[`points${i}`] ?? "1"} className="w-24" />
        </div>)}
        <ErrorText>{state?.error}</ErrorText>
        {state?.ok && <p className="text-sm text-ok">{state.ok}</p>}
        <SubmitButton>Додати письмове питання</SubmitButton>
      </form>
    </details>
  );
}

export function EditWritten({ q, expanded }: { q: Written; expanded?: boolean }) {
  const [open, setOpen] = useState(!!expanded);
  const [state, action] = useQuestionAction(updateWritten);
  return (
    <details open={open} className="min-w-0 open:w-full" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="inline-flex min-h-9 cursor-pointer list-none items-center rounded-lg border-[1.5px] border-khaki px-3 text-sm font-semibold text-olive-dk hover:bg-sand">✎ Виправити письмове</summary>
      {open && <form action={action} className="mt-2 space-y-2 text-sm">
        <input type="hidden" name="questionId" value={q.id} />
        <input type="hidden" name="level" value={q.level} />
        <label className="block">Питання<Textarea name="text" aria-label="Питання" rows={2} defaultValue={state?.values?.text ?? q.text} required /></label>
        <label className="block">Зразкова відповідь<Textarea name="reference" aria-label="Зразкова відповідь" rows={3} defaultValue={state?.values?.reference ?? q.reference} required /></label>
        <p>Критерії та бали. Порожні додаткові критерії не зберігаються; має залишитися хоча б один.</p>
        {Array.from({ length: 6 }, (_, j) => j + 1).map((i) => <div key={i} className="grid grid-cols-[minmax(0,1fr)_80px] gap-2">
          <Input name={`criterion${i}`} className="min-w-0" aria-label={`Критерій ${i}`} placeholder={`Критерій ${i}`} defaultValue={state?.values ? state.values[`criterion${i}`] : q.criteria[i - 1]?.text ?? ""} />
          <Input name={`points${i}`} aria-label={`Бали за критерій ${i}`} type="number" min="0.5" max="5" step="0.5" className="min-w-0" defaultValue={state?.values?.[`points${i}`] ?? q.criteria[i - 1]?.points ?? 1} />
        </div>)}
        <ErrorText>{state?.error}</ErrorText>
        {state?.ok && <p role="status" className="text-sm text-ok">{state.ok}</p>}
        <SubmitButton variant="secondary">Зберегти письмове питання</SubmitButton>
      </form>}
    </details>
  );
}
