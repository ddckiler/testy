"use client";

import { useActionState, useState } from "react";

import { SubmitButton } from "@/components/client";
import { ErrorText } from "@/components/ui";
import type { ImportState } from "@/server/import-preview";

export function MaterialsImportForm({ action, materials = false }: { action: (state: ImportState, form: FormData) => Promise<ImportState>; materials?: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  // React очищає файлове поле після server action; тримаємо вибраний File до підтвердження.
  const [state, submit, pending] = useActionState<ImportState, FormData>(async (previous, data) => {
    if (file) data.set("file", file);
    return action(previous, data);
  }, null);
  const [changed, setChanged] = useState(false);
  const preview = changed ? undefined : state?.preview;
  return (
    <form action={submit} onSubmit={() => setChanged(false)} className="w-full min-w-0 space-y-3">
      <label className="block text-sm font-semibold">{materials ? "Презентація з питаннями з іншого комп’ютера" : "Файл банку питань"}
        <input name="file" type="file" aria-label={materials ? "Файл комплекту презентації" : "Файл банку питань"} accept={materials ? ".testy" : ".json,application/json"} required={!file} disabled={pending} onChange={(event) => { setFile(event.target.files?.[0] ?? null); setChanged(true); }} className="mt-2 block w-full min-w-0 max-w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-sand file:px-3 file:py-2 file:font-semibold" />
      </label>
      {file && <p className="text-sm break-all">Вибрано: {file.name}</p>}
      <p className="text-sm text-muted">{materials ? "Комплект .testy до 55 МБ." : "Банк .json до 5 МБ."} Спочатку перегляньте вміст. Матеріали додадуться окремою копією.</p>
      {preview && <section aria-label="Перегляд імпорту" className="space-y-2 rounded-lg border border-khaki bg-sand/50 p-3 text-sm break-words">
        <h3 className="font-semibold">{preview.title}</h3>
        {preview.slides !== undefined && <p>Слайдів: {preview.slides} · Банків питань: {preview.banks}</p>}
        <p>Додасться питань: {preview.choice + preview.written} · З варіантами: {preview.choice} · Письмових: {preview.written}</p>
        <p>Повторів у файлі: {preview.duplicatesInFile} · Уже є у ваших матеріалах: {preview.duplicatesHere}</p>
        <p className="text-muted">Повтори визначаються за однаковим текстом без регістру й пунктуації. Вони також імпортуються до нової копії; наявні матеріали не перезаписуються.</p>
        {preview.excluded > 0 && <p role="status">Не додасться непридатних питань: {preview.excluded} (однакові варіанти або літери ы, э, ъ, ё).</p>}
        <input type="hidden" name="hash" value={preview.hash} />
      </section>}
      <input type="hidden" name="intent" value={preview ? "confirm" : "preview"} />
      <ErrorText>{changed ? undefined : state?.error}</ErrorText>
      <SubmitButton variant="secondary" pending={preview ? "Імпортую…" : "Перевіряю…"}>{preview ? (materials ? "Імпортувати комплект" : "Завантажити банк") : "Переглянути перед імпортом"}</SubmitButton>
    </form>
  );
}
