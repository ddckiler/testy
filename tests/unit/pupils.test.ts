import { expect, test } from "vitest";

import { verifySecret } from "@/lib/auth/password";
import { addPupilsToClass, renewPin } from "@/server/pupils";

import { freshDb } from "../helpers/db";

test("the teacher can always see a pupil's PIN, and the login still checks the hash", async () => {
  const { db } = await freshDb();
  const teacher = await db.teacher.create({ data: { name: "Вчитель", passwordHash: "x" } });
  const klass = await db.class.create({ data: { teacherId: teacher.id, name: "7-Б" } });
  const pins = await addPupilsToClass(db, klass.id, ["Бойко Анна", "Гнатюк Юлія"]);
  const pupils = await db.pupil.findMany({ where: { classId: klass.id }, orderBy: { position: "asc" } });
  expect(pupils.map((p) => [p.fullName, p.pin, p.position])).toEqual([["Бойко Анна", pins[0].pin, 1], ["Гнатюк Юлія", pins[1].pin, 2]]);
  expect(await verifySecret(pins[0].pin, pupils[0].pinHash)).toBe(true);

  await db.authAttempt.create({ data: { kind: "PIN", key: pupils[0].id } });
  const fresh = await renewPin(db, pupils[0].id);
  const after = await db.pupil.findUniqueOrThrow({ where: { id: pupils[0].id } });
  expect(after.pin).toBe(fresh);
  expect(await verifySecret(fresh, after.pinHash)).toBe(true);
  expect(await db.authAttempt.count({ where: { kind: "PIN", key: pupils[0].id } })).toBe(0);
});
