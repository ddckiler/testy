/**
 * Правопис офлайн: бібліотека pravopys (Hunspell у WASM і словник ВЕСУМ, без нативних
 * модулів — однаково на Маку й Windows).
 * Ловить слова, яких у мові немає: «Посполітій», «Провинція», «Війском», «лагерь».
 * Узгодження («польських шляхти») і слів не до речі («у патині атмосфери») не бачить.
 */
import { loadPravopys, type Pravopys } from "pravopys";

import { editDistance, stripEnding } from "./normalize";

/**
 * Слово з помилкою. `fix` — як воно написане на слайдах: словник пропонує слово, яке є
 * в презентації («Посполітій» → «Посполитій», «козацке» → «козацьке»).
 */
export type LangIssue = { fragment: string; fix?: string };
/** Перевірка мови для однієї презентації. */
export type LangCheck = { issues(text: string): Promise<LangIssue[]> };

let speller: Promise<Pravopys> | undefined;

/** Слово: літери (з наголосом), усередині — апостроф чи дефіс. */
const WORDS = /[\p{L}\p{M}]+(?:['’ʼ-][\p{L}\p{M}]+)*/gu;
const key = (w: string) => w.toLowerCase().replace(/[’ʼ]/g, "'").replace(/\u0301/g, "");
/** Скорочення великими літерами словник не знає; pravopys пропускає їх до п'яти літер. */
const abbreviation = (w: string) => w === w.toUpperCase() && w.length <= 6;

/**
 * Перевірка мови для презентації: слова з її слайдів (з будь-яким закінченням —
 * «Тасколадом», «регіментарів», «у Суботові») теж правильні, бо назви й терміни
 * вчителя словник може не знати. Виправлення пропонуємо лише словом зі слайдів:
 * інші підказки словника бувають безглузді («сахар» → «савар», проба 20.10).
 */
export async function langCheck(slidesText: string): Promise<LangCheck> {
  // Словник вантажиться раз на процес: ~0,3 с і ~150 МБ пам'яті.
  const uk = await (speller ??= loadPravopys());
  // pravopys називає хибну половину складного слова, тож і зі слайдів беремо слова цілими й частинами.
  const words = new Set((slidesText.match(WORDS) ?? []).map(key).flatMap((w) => [w, ...w.split("-")]));
  const stems = new Set([...words].map(stripEnding));
  const known = (w: string) => words.has(key(w)) || stems.has(stripEnding(key(w)));
  return {
    async issues(text) {
      const wrong = new Set(uk.check(String(text ?? ""), { suggestions: 0 }).map((x) => x.word));
      return [...wrong]
        .filter((w) => !known(w) && !abbreviation(w))
        .map((w) => {
          const fix = uk.suggest(w).find((x) => known(x) && editDistance(x, w) <= 2);
          return fix ? { fragment: w, fix } : { fragment: w };
        });
    },
  };
}
