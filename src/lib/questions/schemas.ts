/**
 * JSON-схеми відповідей ШІ: llama-server перетворює їх на граматику, тож відповідь завжди розбирається.
 *
 * Без `maxLength` у рядках: у пробі 18.10 (llama.cpp 0.7.0) з ним 19 з 30 відповідей
 * обривалися на півслові — граматика заходила в глухий кут на кирилиці. Довжину
 * тримає промпт, а надто довгі відповіді ловлять перевірки коду.
 */
const arr = (items: object, min: number, max: number) => ({ type: "array", items, minItems: min, maxItems: max });
const str = () => ({ type: "string" });

/** Цитата — першою: модель спершу бере факт зі слайда, а вже потім пише питання. */
export const choiceSchema = (k: number) => ({
  type: "object",
  additionalProperties: false,
  required: ["questions"],
  properties: {
    questions: arr(
      {
        type: "object",
        additionalProperties: false,
        required: ["slides", "quote", "question", "answer", "distractors", "explanation"],
        properties: {
          slides: arr({ type: "integer" }, 1, 3),
          quote: str(),
          question: str(),
          answer: str(),
          distractors: arr(str(), 3, 3),
          explanation: str(),
        },
      },
      k,
      k,
    ),
  },
});

export const writtenSchema = (k: number) => ({
  type: "object",
  additionalProperties: false,
  required: ["questions"],
  properties: {
    questions: arr(
      {
        type: "object",
        additionalProperties: false,
        required: ["slides", "quote", "question", "reference_answer", "criteria"],
        properties: {
          slides: arr({ type: "integer" }, 1, 3),
          quote: str(),
          question: str(),
          reference_answer: str(),
          criteria: arr({ type: "object", additionalProperties: false, required: ["text", "points"], properties: { text: str(), points: { type: "integer", minimum: 1, maximum: 2 } } }, 2, 4),
        },
      },
      k,
      k,
    ),
  },
});

export const OPTION_LABELS = ["А", "Б", "В", "Г"] as const;

export const verifySchema = (k: number) => ({
  type: "object",
  additionalProperties: false,
  required: ["questions"],
  properties: {
    questions: arr(
      {
        type: "object",
        additionalProperties: false,
        required: ["options", "ambiguous", "language_ok"],
        properties: {
          options: arr(
            { type: "object", additionalProperties: false, required: ["label", "correct", "true_by_slides"], properties: { label: { type: "string", enum: [...OPTION_LABELS] }, correct: { type: "boolean" }, true_by_slides: { type: "boolean" } } },
            4,
            4,
          ),
          ambiguous: { type: "boolean" },
          language_ok: { type: "boolean" },
        },
      },
      k,
      k,
    ),
  },
});

export const proofreadSchema = (n: number) => ({ type: "object", additionalProperties: false, required: ["lines"], properties: { lines: arr(str(), n, n) } });
