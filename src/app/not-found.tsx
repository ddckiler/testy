import { LinkButton } from "@/components/ui";

export default function NotFound() {
  return (
    <section className="mx-auto max-w-xl px-4 py-12" aria-labelledby="missing-title">
      <p className="kicker mb-3">404 · Ухилес27</p>
      <h1 id="missing-title" className="display text-3xl text-olive-dk">Сторінку не знайдено</h1>
      <p className="mt-3 mb-6 text-muted">Матеріал могли видалити або посилання застаріло. Поверніться до головної та виберіть потрібний розділ.</p>
      <LinkButton href="/">До головної</LinkButton>
    </section>
  );
}
