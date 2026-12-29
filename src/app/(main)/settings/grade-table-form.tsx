"use client";

import { useActionState, useState } from "react";

import { SubmitButton } from "@/components/client";
import { ErrorText } from "@/components/ui";
import { resetGradeTable, saveGradeTable } from "@/server/actions/settings";

export function GradeTableForm({ table, custom }: { table: number[]; custom: boolean }) {
  const [state, action] = useActionState(saveGradeTable, null);
  const [values, setValues] = useState(() => table.slice(1).map(String));
  return (
    <>
      <form action={action} className="space-y-4">
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
          {values.map((v, i) => (
            <label key={i} className="text-sm">
              <span className="mb-1 block font-semibold">Оцінка {i + 2} — від, %</span>
              <input name={`g${i + 2}`} type="number" step="0.01" min={0} max={100} value={v} onChange={(e) => {
                const value = e.currentTarget.value;
                setValues((previous) => previous.map((old, index) => index === i ? value : old));
              }} className="w-full rounded-lg border border-khaki px-3 py-2" />
            </label>
          ))}
        </div>
        <ErrorText>{state?.error}</ErrorText>
        {state?.ok && <p className="text-sm text-ok">{state.ok}</p>}
        <SubmitButton>Зберегти</SubmitButton>
      </form>
      {custom && (
        <form action={resetGradeTable} className="mt-3">
          <button className="text-sm text-muted underline">Повернути рівні смуги</button>
        </form>
      )}
    </>
  );
}
