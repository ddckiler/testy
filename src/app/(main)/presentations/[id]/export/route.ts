import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";
import { exportMaterials } from "@/server/materials";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const teacher = await requireTeacher();
  const { id } = await params;
  try {
    const data = await exportMaterials(await getDb(), teacher.id, id);
    return new Response(Buffer.from(data), { headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": 'attachment; filename="materials.testy"',
      "Cache-Control": "no-store",
    } });
  } catch (err) {
    return new Response(err instanceof Error ? err.message : "Не вдалося експортувати комплект.", { status: 409 });
  }
}
