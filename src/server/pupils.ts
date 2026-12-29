import { hashSecret } from "@/lib/auth/password";
import { generatePin } from "@/lib/auth/pin";

import type { Db } from "./db";

/**
 * Учні класу з тексту: рядок — одне ім'я, кожному свій PIN. Сам PIN теж
 * зберігаємо — учитель бачить його в «Класах»; вхід перевіряє хеш.
 */
export async function addPupilsToClass(db: Db, classId: string, names: string[]): Promise<{ name: string; pin: string }[]> {
  const last = await db.pupil.aggregate({ where: { classId }, _max: { position: true } });
  let position = last._max.position ?? 0;
  const pins: { name: string; pin: string }[] = [];
  for (const name of names) {
    const pin = generatePin();
    await db.pupil.create({ data: { classId, fullName: name, pin, pinHash: await hashSecret(pin), position: ++position } });
    pins.push({ name, pin });
  }
  return pins;
}

/** Учень, що вписав себе сам на уроці: у кінець списку класу, зі своїм PIN — для майбутніх контрольних. */
export async function registerPupil(db: Db, classId: string, name: string) {
  const last = await db.pupil.aggregate({ where: { classId }, _max: { position: true } });
  const pin = generatePin();
  return db.pupil.create({ data: { classId, fullName: name, pin, pinHash: await hashSecret(pin), position: (last._max.position ?? 0) + 1 } });
}

/** Новий PIN учню. Знімає й блокування: його міг «заробити» чужий телефон п'ятьма хибними спробами. */
export async function renewPin(db: Db, pupilId: string): Promise<string> {
  const pin = generatePin();
  await db.pupil.update({ where: { id: pupilId }, data: { pin, pinHash: await hashSecret(pin) } });
  await db.authAttempt.deleteMany({ where: { kind: "PIN", key: pupilId } });
  return pin;
}
