/** Вузькі ознаки того, що питання відсилає до відсутнього опису.
 * Формулювання з умовою після двокрапки або у попередньому реченні допускаємо. */
const missingDescription = /(?<!\p{L})(?:(?:з|із|за)\s+(?:даними|цими|такими|наведеними|вказаними|зазначеними)\s+(?:характеристиками|параметрами|умовами|ознаками)|(?:на|у|в)\s+(?:цьому|даному|наведеному)\s+(?:слайді|рисунку|прикладі)|(?:у|в)\s+(?:цьому|даному)\s+випадку)(?!\p{L})/iu;
const barePronoun = /^(?:що це(?: таке)?|як (?:це|він|вона|воно) працює|чому це (?:важливо|відбувається)|поясніть це|які його (?:функції|властивості))[?!.\s]*$/iu;

export function lacksContext(question: string): boolean {
  if (typeof question !== "string" || !question.trim()) return true;
  const text = question.trim().replace(/\s+/g, " ");
  if (barePronoun.test(text)) return true;
  const match = missingDescription.exec(text);
  if (!match) return false;
  const before = text.slice(0, match.index);
  const after = text.slice(match.index + match[0].length);
  return !/[.!?]\s+\S/u.test(before + " ") && !/[:(]\s*[^\s?!.):]/u.test(after) && !/:\s*\S/u.test(before);
}
