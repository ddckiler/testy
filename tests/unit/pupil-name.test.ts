import { describe, expect, test } from "vitest";

import { cleanPupilName, sameName } from "@/lib/pupil-name";

describe("a pupil types their own name", () => {
  test("tidied up: spaces, capitals, apostrophe, double-barrelled names", () => {
    expect(cleanPupilName("  марко   КОВАЛЬЧУК ")).toEqual({ name: "Марко Ковальчук", words: ["марко", "ковальчук"] });
    expect(cleanPupilName("анна-марія д'якова")).toMatchObject({ name: "Анна-Марія Д’якова" });
  });

  test("needs name and surname, letters and digits only, not too long", () => {
    expect(cleanPupilName("Олег")).toHaveProperty("error");
    expect(cleanPupilName("Олег Іваненко!")).toHaveProperty("error");
    expect(cleanPupilName("О. Іваненко")).toHaveProperty("error");
    expect(cleanPupilName("а б в г ґ")).toHaveProperty("error");
  });

  // Цифри в імені: позивний, номер у групі, клас.
  test("digits are allowed and kept as typed", () => {
    expect(cleanPupilName("олег 7Б")).toEqual({ name: "Олег 7Б", words: ["олег", "7б"] });
    expect(cleanPupilName("Сокіл 21")).toMatchObject({ name: "Сокіл 21" });
    expect(cleanPupilName("Іваненко 2")).toMatchObject({ name: "Іваненко 2" });
  });

  test("the same pupil whatever the order, case or patronymic in the list", () => {
    const typed = (s: string) => (cleanPupilName(s) as { words: string[] }).words;
    expect(sameName(typed("олег іваненко"), "Іваненко Олег")).toBe(true);
    expect(sameName(typed("Олег Іваненко"), "Іваненко Олег Петрович")).toBe(true);
    expect(sameName(typed("Олег Петренко"), "Іваненко Олег")).toBe(false);
    expect(sameName(typed("Д'якова Анна"), "Анна Д’якова")).toBe(true);
  });
});
