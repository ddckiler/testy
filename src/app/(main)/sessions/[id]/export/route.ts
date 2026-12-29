import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";
import { resultsWorkbook } from "@/server/export";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const teacher = await requireTeacher();
  const db = await getDb();
  const session = await db.session.findFirst({ where: { id, test: { teacherId: teacher.id } } });
  if (!session) return new Response("Не знайдено", { status: 404 });
  const { buffer, fileName } = await resultsWorkbook(db, session.id);
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="results.xlsx"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    },
  });
}
