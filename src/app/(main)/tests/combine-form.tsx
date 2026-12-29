"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/client";
import { ErrorText, Input } from "@/components/ui";
import { combineForLesson } from "@/server/actions/questions";

export function CombineForm({ tests }: { tests: { id: string; title: string; count: number }[] }) {
  const [state, action] = useActionState(combineForLesson, null);
  return <details className="mb-4 rounded-xl border border-khaki bg-paper p-4">
    <summary className="cursor-pointer font-semibold">Об’єднати тести для уроку</summary>
    <form action={action} className="mt-3 space-y-3">
      <fieldset className="space-y-1"><legend className="font-semibold">Виберіть два або більше готових тестів</legend>
        {tests.map((t) => <label key={t.id} className="flex items-center gap-2 break-words py-1"><input name="testId" type="checkbox" value={t.id} />{t.title} ({t.count})</label>)}
      </fieldset>
      <label className="block">Назва спільного тесту (необов’язково)<Input name="title" maxLength={120} /></label>
      <p className="text-sm text-muted">Активні питання додадуться до нового банку. Кількість питань на учня підсумовується, до 40 кожного типу. Спільний урок матиме одну оцінку й почнеться без обмеження часу.</p>
      <ErrorText>{state?.error}</ErrorText>
      <SubmitButton pending="Об’єдную…">Створити спільний тест</SubmitButton>
    </form>
  </details>;
}
