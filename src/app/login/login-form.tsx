"use client";

import { useActionState } from "react";

import { SubmitButton } from "@/components/client";
import { ErrorText, Field, Input } from "@/components/ui";
import { login, resetPassword } from "@/server/actions/auth";

export function LoginForm() {
  const [state, action] = useActionState(login, null);
  return (
    <form action={action} className="space-y-4">
      <Field label="Пароль" htmlFor="password">
        <Input id="password" name="password" type="password" required autoFocus />
      </Field>
      <ErrorText>{state?.error}</ErrorText>
      <SubmitButton pending="Перевіряю…">УВІЙТИ ▸</SubmitButton>
    </form>
  );
}

/** Новий пароль замість забутого: ключ приходить від значка програми. */
export function ResetForm({ token }: { token: string }) {
  const [state, action] = useActionState(resetPassword, null);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <Field label="Новий пароль" htmlFor="password">
        <Input id="password" name="password" type="password" required minLength={6} autoFocus />
      </Field>
      <Field label="Новий пароль ще раз" htmlFor="confirm">
        <Input id="confirm" name="confirm" type="password" required minLength={6} />
      </Field>
      <ErrorText>{state?.error}</ErrorText>
      <SubmitButton pending="Зберігаю…">ЗБЕРЕГТИ Й УВІЙТИ ▸</SubmitButton>
    </form>
  );
}
