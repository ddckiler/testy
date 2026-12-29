import { requireTeacher } from "@/server/auth";
import { supportBundle } from "@/server/support";

/** «Зберегти журнали»: архів журналів, щоб надіслати в месенджері. */
export async function GET() {
  await requireTeacher();
  const day = new Date().toISOString().slice(0, 10);
  return new Response(new Uint8Array(supportBundle()), {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="testy-zhurnaly-${day}.zip"` },
  });
}
