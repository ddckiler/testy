/**
 * Правопис офлайн: Hunspell у WASM (hunspell-asm, MIT — без нативних
 * модулів, однаково на Маку й Windows) зі словником ВЕСУМ (`src/dict`, MPL 1.1).
 * Ловить слова, яких у мові немає: «Посполітій», «Провинція», «Війском», «лагерь».
 * Узгодження («польських шляхти») і слів не до речі («у патині атмосфери») не бачить.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { loadModule, type Hunspell } from "hunspell-asm";

import { editDistance, stripEnding } from "./normalize";

/**
 * Слово з помилкою. `fix` — як воно написане на слайдах: словник пропонує слово, яке є
 * в презентації («Посполітій» → «Посполитій», «козацке» → «козацьке»).
 */
export type LangIssue = { fragment: string; fix?: string };
/** Перевірка мови для однієї презентації. */
export type LangCheck = { issues(text: string): Promise<LangIssue[]> };

/** Тека словника: у програмі її передає оболонка (resources/server/dict), у розробці й тестах — `src/dict`. */
export const dictDir = () => process.env.TESTY_DICT_DIR ?? join(process.cwd(), "src", "dict");

let engine: Promise<Hunspell> | undefined;
/** Словник вантажиться раз на процес: ~2,5 с і ~90 МБ пам'яті. */
function hunspell(): Promise<Hunspell> {
  engine ??= (async () => {
    const factory = await loadModule();
    const dir = dictDir();
    const aff = factory.mountBuffer(readFileSync(join(dir, "uk_UA.aff")), "uk_UA.aff");
    const dic = factory.mountBuffer(readFileSync(join(dir, "uk_UA.dic")), "uk_UA.dic");
    return factory.create(aff, dic);
  })();
  return engine;
}

/** Слово: літери (з наголосом), усередині — апостроф чи дефіс. */
const WORDS = /[\p{L}\p{M}]+(?:['’ʼ-][\p{L}\p{M}]+)*/gu;
const key = (w: string) => w.toLowerCase().replace(/[’ʼ]/g, "'").replace(/\p{M}/gu, "");
/** Латиницю ловить foreignWords, а скорочення великими літерами («ШІ», «УФ», «ТЗ») словник не знає. */
const skipped = (w: string) => /[a-z]/i.test(w) || w.length < 2 || (w === w.toUpperCase() && w.length <= 6);

/**
 * Перевірка мови для презентації: слова з її слайдів (з будь-яким закінченням —
 * «Тасколадом», «регіментарів», «у Суботові») теж правильні, бо назви й терміни
 * вчителя словник може не знати. Виправлення пропонуємо лише словом зі слайдів:
 * інші підказки словника бувають безглузді («сахар» → «савар», проба 20.10).
 */
export async function langCheck(slidesText: string): Promise<LangCheck> {
  const h = await hunspell();
  const words = new Set((slidesText.match(WORDS) ?? []).map(key));
  const stems = new Set([...words].map(stripEnding));
  const known = (w: string) => words.has(key(w)) || stems.has(stripEnding(key(w)));
  const ok = (w: string) => skipped(w) || h.spell(w.replace(/[’ʼ]/g, "'")) || known(w) || (w.includes("-") && w.split("-").every((p) => skipped(p) || h.spell(p) || known(p)));
  return {
    async issues(text) {
      return [...new Set(String(text ?? "").match(WORDS) ?? [])]
        .filter((w) => !ok(w))
        .map((w) => {
          const fix = h.suggest(w.replace(/[’ʼ]/g, "'")).slice(0, 3).find((x) => known(x) && editDistance(x, w) <= 2);
          return fix ? { fragment: w, fix } : { fragment: w };
        });
    },
  };
}
