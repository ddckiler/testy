import { jwtVerify, SignJWT } from "jose";

/** Кука вчителя: 30 днів, `e` — покоління сесій (Teacher.sessionEpoch), як у PrintParadise. */
export const TEACHER_COOKIE = "testy_teacher";
/** Кука учня: на один урок (12 год), прив'язана до спроби і пристрою. */
export const PUPIL_COOKIE = "testy_pupil";

export type TeacherClaims = { teacherId: string; epoch: number };
export type PupilClaims = { attemptId: string; deviceId: string };

export async function signTeacherToken(c: TeacherClaims, key: Uint8Array): Promise<string> {
  return new SignJWT({ t: c.teacherId, e: c.epoch }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("30d").setAudience("teacher").sign(key);
}

export async function verifyTeacherToken(token: string | undefined, key: Uint8Array): Promise<TeacherClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key, { audience: "teacher" });
    return typeof payload.t === "string" && typeof payload.e === "number" ? { teacherId: payload.t, epoch: payload.e } : null;
  } catch {
    return null;
  }
}

export async function signPupilToken(c: PupilClaims, key: Uint8Array): Promise<string> {
  return new SignJWT({ a: c.attemptId, d: c.deviceId }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("12h").setAudience("pupil").sign(key);
}

export async function verifyPupilToken(token: string | undefined, key: Uint8Array): Promise<PupilClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key, { audience: "pupil" });
    return typeof payload.a === "string" && typeof payload.d === "string" ? { attemptId: payload.a, deviceId: payload.d } : null;
  } catch {
    return null;
  }
}
