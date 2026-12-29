import { describe, expect, test } from "vitest";

import { langCheck } from "@/lib/text/spell";

// Слайди презентації: назви з них — не помилки, навіть з іншим закінченням.
const SLIDES = "Національне приниження українців у Речі Посполитій. Богдан Хмельницький мав хутір Суботів. Регіментарі Потоцький і Калиновський. Тасколад агенції.";

describe("offline spelling (uk_UA, Hunspell)", () => {
  test("words that do not exist are flagged with what the dictionary suggests", async () => {
    const lc = await langCheck(SLIDES);
    // Назва зі слайдів з помилкою — з виправленням, як на слайдах; іншим підказкам словника не віримо («сахар» → «савар»).
    expect(await lc.issues("Чим православні українці страждали в Речі Посполітій?")).toEqual([{ fragment: "Посполітій", fix: "Посполитій" }]);
    expect(await lc.issues("Клей чи сахар")).toEqual([{ fragment: "сахар" }]);
    // Неіснуючі слова з оцінки наосліп 20.10.
    for (const [line, word] of [
      ["Провинція під прямим контролем Польщі", "Провинція"],
      ["Гетьманщиною чи Війском Запорозьким", "Війском"],
      ["Всі військовий лагерь та спорядження", "лагерь"],
      ["Умови миру з Реччю Посполитою", "Реччю"],
      ["Асміляція вуглекислого газу", "Асміляція"],
      ["Він захопив козацке військо", "козацке"],
    ])
      expect((await lc.issues(line)).map((x) => x.fragment)).toEqual([word]);
  }, 30_000);

  test("correct text, slide words with other endings, abbreviations, formulas and Latin pass", async () => {
    const lc = await langCheck(SLIDES);
    for (const line of [
      "Він був сотником у Суботові.",
      "Скільки регіментарів командувало військом?",
      "Що зберігає Тасколадом агенція?",
      "Їжа, деревина, кам’яне вугілля та нафта.",
      "CO₂, H₂O та хлорофіл",
      "Озоновий шар, що захищає від УФ.",
      "Наприкінці квітня-травня 1648 року",
      "Повідомлення в Telegram",
    ])
      expect(await lc.issues(line)).toEqual([]);
  }, 30_000);
});
