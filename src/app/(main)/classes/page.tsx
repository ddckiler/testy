import Link from "next/link";

import { SubmitButton } from "@/components/client";
import { Card, Empty, Input, Title } from "@/components/ui";
import { pupils as pupilsWord } from "@/lib/plural";
import { createClass } from "@/server/actions/classes";
import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";

export default async function ClassesPage() {
  const teacher = await requireTeacher();
  const classes = await (await getDb()).class.findMany({
    where: { teacherId: teacher.id, archivedAt: null },
    include: { _count: { select: { pupils: { where: { removedAt: null } } } } },
    orderBy: { name: "asc" },
  });
  return (
    <>
      <Title>Класи</Title>
      <Card className="mb-6">
        <form action={createClass} className="flex flex-wrap items-end gap-3">
          <label className="min-w-48 flex-1">
            <span className="mb-1.5 block text-sm font-semibold text-olive-dk">Новий клас</span>
            <Input name="name" placeholder="Наприклад, 7-Б" required maxLength={40} />
          </label>
          <SubmitButton>Створити</SubmitButton>
        </form>
      </Card>
      {classes.length === 0 ? (
        <Empty>Класів ще немає. Створіть перший — далі вставите список учнів.</Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          {classes.map((c) => (
            <Link key={c.id} href={`/classes/${c.id}`}>
              <Card className="hover:border-olive">
                <h2 className="text-lg font-semibold">{c.name}</h2>
                <p className="text-muted">
                  {c._count.pupils} {pupilsWord(c._count.pupils)}
                </p>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
