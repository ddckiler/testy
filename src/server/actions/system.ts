"use server";

import { revalidatePath } from "next/cache";

import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";
import { runSystemCheck } from "@/server/system-check";

import type { DataState } from "./data";

/** «Перевірити зараз» в «Налаштуваннях»: пробний запит до ШІ, коли той вільний. */
export async function checkSystemNow(): Promise<DataState> {
  await requireTeacher();
  if (await (await getDb()).job.findFirst({ where: { status: "running" } })) return { error: "ШІ зараз складає чи перевіряє — перевірте систему, коли закінчить." };
  try {
    await runSystemCheck();
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Не вдалося перевірити систему." };
  }
  revalidatePath("/settings");
  return { ok: "Перевірено." };
}
