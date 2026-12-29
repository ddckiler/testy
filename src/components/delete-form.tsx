"use client";

import { useActionState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

type State = { error?: string } | null;

/** Кнопка з підтвердженням: спершу «Точно?», потім дія. */
export function ConfirmButton({ question, children, className }: { question: string; children: ReactNode; className: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={className}
      onClick={(e) => {
        if (!window.confirm(question)) e.preventDefault();
      }}
    >
      {pending ? "ЗАЧЕКАЙТЕ…" : children}
    </button>
  );
}

export const DANGER_BTN = "min-h-11 rounded-lg border-[1.5px] border-stamp/60 px-3.5 font-mono text-[12px] font-semibold tracking-[0.1em] text-stamp hover:bg-stamp-soft/60";

/**
 * Видалити: що саме зникне — у питанні підтвердження, а коли зараз не можна (іде урок,
 * ШІ ще працює) — пояснення під кнопкою.
 */
export function DeleteForm({ action, fields, question, children = "ВИДАЛИТИ" }: { action: (state: State, form: FormData) => Promise<State>; fields: Record<string, string>; question: string; children?: ReactNode }) {
  const [state, run] = useActionState(action, null);
  return (
    <form action={run} className="flex flex-col items-end gap-1.5">
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <ConfirmButton question={question} className={DANGER_BTN}>
        {children}
      </ConfirmButton>
      {state?.error && (
        <p role="alert" className="max-w-[300px] text-right text-sm font-semibold text-stamp">
          {state.error}
        </p>
      )}
    </form>
  );
}
