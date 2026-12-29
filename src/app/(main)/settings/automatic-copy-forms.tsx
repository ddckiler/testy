"use client";

import { useActionState } from "react";

import { SubmitButton } from "@/components/client";
import { ErrorText, Select } from "@/components/ui";
import { restoreAutomaticCopy, saveAutomaticCopy } from "@/server/actions/data";
import type { AutomaticCopy } from "@/server/automatic-backup";

export function AutomaticCopyForms({ copies }: { copies: AutomaticCopy[] }) {
  const [save, saveAction] = useActionState(saveAutomaticCopy, null);
  const [restore, restoreAction] = useActionState(restoreAutomaticCopy, null);
  return <div className="min-w-0 space-y-4">
    <form action={saveAction} className="space-y-2">
      <SubmitButton variant="secondary" pending="Зберігаю…">Зберегти копію зараз</SubmitButton>
      <ErrorText>{save?.error}</ErrorText>
      {save?.ok && <p role="status" className="text-sm text-ok">{save.ok}</p>}
    </form>
    {copies.length > 0 ? <form action={restoreAction} className="space-y-3 border-t border-khaki pt-3">
      <label className="block text-sm font-semibold">Відновити автоматичну копію
        <Select name="copy" className="mt-2 w-full min-w-0" aria-label="Автоматична копія">
          {copies.map((copy) => <option key={copy.id} value={copy.id}>{new Date(copy.at).toLocaleString("uk-UA")}</option>)}
        </Select>
      </label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" required className="mt-1" />Підтверджую: після перезапуску поточні дані буде замінено вибраною копією.</label>
      <SubmitButton variant="secondary" pending="Готую…">Відновити вибрану копію</SubmitButton>
      <ErrorText>{restore?.error}</ErrorText>
      {restore?.ok && <p role="status" className="text-sm text-ok">{restore.ok}</p>}
    </form> : <p className="text-sm text-muted">Автоматичних копій ще немає. Можна зберегти першу зараз.</p>}
  </div>;
}
