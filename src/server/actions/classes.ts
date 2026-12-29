"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";
import { addPupilsToClass, renewPin } from "@/server/pupils";
import { classDeletionBlock, deleteClass } from "@/server/removal";

export type PinsState = { error?: string; pins?: { name: string; pin: string }[] } | null;

async function ownClass(classId: string) {
  const teacher = await requireTeacher();
  const db = await getDb();
  const klass = await db.class.findFirst({ where: { id: classId, teacherId: teacher.id } });
  if (!klass) redirect("/classes");
  return { db, klass };
}

export async function createClass(form: FormData): Promise<void> {
  const teacher = await requireTeacher();
  const name = String(form.get("name") ?? "").trim().slice(0, 40);
  if (!name) return;
  const klass = await (await getDb()).class.create({ data: { teacherId: teacher.id, name } });
  redirect(`/classes/${klass.id}`);
}

/** Учні з тексту: рядок — одне ім'я. PIN-и потім завжди видно в «Класах». */
export async function addPupils(_: PinsState, form: FormData): Promise<PinsState> {
  const { db, klass } = await ownClass(String(form.get("classId")));
  const names = String(form.get("names") ?? "")
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*\d+[.)]\s*/, "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (!names.length) return { error: "Вставте список: кожен учень з нового рядка." };
  if (names.length > 60) return { error: "За раз — до 60 учнів." };
  if (names.some((n) => n.length > 80)) return { error: "Задовге ім'я (до 80 знаків)." };
  const pins = await addPupilsToClass(db, klass.id, names);
  revalidatePath(`/classes/${klass.id}`);
  return { pins };
}

export async function resetPin(_: PinsState, form: FormData): Promise<PinsState> {
  const pupilId = String(form.get("pupilId"));
  const db = await getDb();
  const pupil = await db.pupil.findUnique({ where: { id: pupilId } });
  if (!pupil) return { error: "Учня не знайдено." };
  await ownClass(pupil.classId);
  const pin = await renewPin(db, pupil.id);
  revalidatePath(`/classes/${pupil.classId}`);
  return { pins: [{ name: pupil.fullName, pin }] };
}

export async function removePupil(form: FormData): Promise<void> {
  const db = await getDb();
  const pupil = await db.pupil.findUnique({ where: { id: String(form.get("pupilId")) } });
  if (!pupil) return;
  await ownClass(pupil.classId);
  await db.pupil.update({ where: { id: pupil.id }, data: { removedAt: new Date() } });
  revalidatePath(`/classes/${pupil.classId}`);
}

export type RemoveClassState = { error?: string } | null;

/** Видалити клас разом з учнями та їхніми уроками й оцінками. */
export async function removeClass(_: RemoveClassState, form: FormData): Promise<RemoveClassState> {
  const { db, klass } = await ownClass(String(form.get("classId")));
  const block = await classDeletionBlock(db, klass.id);
  if (block) return { error: block };
  await deleteClass(db, klass.id);
  revalidatePath("/classes");
  redirect("/classes");
}
