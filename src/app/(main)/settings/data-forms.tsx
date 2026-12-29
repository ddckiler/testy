"use client";

import { useActionState } from "react";

import { SubmitButton } from "@/components/client";
import { ErrorText, Input } from "@/components/ui";
import { restoreFromFile, saveWifi, startNewYear } from "@/server/actions/data";
import { checkSystemNow } from "@/server/actions/system";

const Ok = ({ text }: { text?: string }) => (text ? <p className="text-sm text-ok">{text}</p> : null);

export function RestoreForm() {
  const [state, action] = useActionState(restoreFromFile, null);
  return (
    <form action={action} className="space-y-2">
      <input name="file" type="file" aria-label="Файл копії даних" accept=".db" required className="min-w-0 max-w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-sand file:px-3 file:py-2 file:font-semibold" />
      <ErrorText>{state?.error}</ErrorText>
      <Ok text={state?.ok} />
      <SubmitButton variant="secondary" pending="Перевіряю…">Відновити з копії</SubmitButton>
    </form>
  );
}

export function SystemCheckForm({ again }: { again: boolean }) {
  const [state, action] = useActionState(checkSystemNow, null);
  return (
    <form action={action} className="space-y-2">
      <ErrorText>{state?.error}</ErrorText>
      <SubmitButton variant="secondary" pending="Перевіряю, до хвилини…">
        {again ? "Перевірити ще раз" : "Перевірити зараз"}
      </SubmitButton>
    </form>
  );
}

export function NewYearForm() {
  const [state, action] = useActionState(startNewYear, null);
  return (
    <form action={action} className="space-y-2">
      <p className="text-sm text-muted">Стирає учнів, класи, уроки й оцінки. Перед тим програма сама робить копію. Тести й презентації лишаються.</p>
      <Input name="confirm" aria-label="Підтвердження нового навчального року" placeholder="напишіть «так»" className="max-w-48" />
      <ErrorText>{state?.error}</ErrorText>
      <Ok text={state?.ok} />
      <SubmitButton variant="danger" pending="Стираю…">Почати новий навчальний рік</SubmitButton>
    </form>
  );
}

export function WifiForm({ ssid, password }: { ssid: string; password: string }) {
  const [state, action] = useActionState(saveWifi, null);

  return (
    <form action={action} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <label className="text-sm">
        <span className="mb-1 block font-semibold">Назва мережі</span>
        <Input name="ssid" defaultValue={ssid} maxLength={32} placeholder="Klas-7B" />
      </label>
      <label className="text-sm">
        <span className="mb-1 block font-semibold">Пароль</span>
        <Input name="password" defaultValue={password} maxLength={63} />
      </label>
      <SubmitButton variant="secondary">Зберегти</SubmitButton>
      <div className="sm:col-span-3">
        <ErrorText>{state?.error}</ErrorText>
        <Ok text={state?.ok} />
      </div>
    </form>
  );
}
