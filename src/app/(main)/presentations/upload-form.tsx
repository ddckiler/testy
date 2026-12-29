"use client";

import { useActionState } from "react";

import { SubmitButton } from "@/components/client";
import { ErrorText, Textarea } from "@/components/ui";
import { ACCEPT } from "@/lib/parse/formats";
import { uploadPresentation } from "@/server/actions/presentations";

export function UploadForm() {
  const [state, action] = useActionState(uploadPresentation, null);
  return (
    <form action={action} className="space-y-3">
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold text-olive-dk">Нова презентація</span>
        <input name="file" type="file" required accept={ACCEPT} className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-olive file:px-4 file:py-2 file:font-semibold file:text-[#F2ECD9]" />
      </label>
      <p className="text-sm text-muted">PowerPoint (.pptx, .ppt), PDF, Word (.docx, .doc), LibreOffice, текст чи фото з текстом (JPG, PNG), до 50 МБ. З Google Slides, Canva чи Keynote — спершу збережіть як .pptx або PDF.</p>
      <ErrorText>{state?.error}</ErrorText>
      <SubmitButton pending="Завантажую…">Завантажити</SubmitButton>
    </form>
  );
}

/** Вставити текст: конспект з Word, Блокнота чи сайту без файлу — Блокнот не підсуне порожній файл. */
export function PasteForm() {
  const [state, action] = useActionState(uploadPresentation, null);
  return (
    <form action={action} className="mt-4 space-y-3 border-t border-khaki pt-4">
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold text-olive-dk">Або вставте текст</span>
        <Textarea name="text" required rows={5} placeholder="Скопіюйте конспект з Word, Блокнота чи сайту й вставте сюди (Ctrl+V)" />
      </label>
      <p className="text-sm text-muted">Перший рядок стане назвою, заголовки — частинами, з яких складуться питання.</p>
      <ErrorText>{state?.error}</ErrorText>
      <SubmitButton pending="Створюю…">Створити з тексту</SubmitButton>
    </form>
  );
}
