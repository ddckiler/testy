import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { join } from "node:path";

/**
 * Клієнт локальної моделі (llama-server, OpenAI-сумісний /v1/chat/completions).
 *
 * - live — живий запит;
 * - record — живий запит + зразок відповіді у теку зразків;
 * - replay — лише зразки, мережі немає взагалі (так ідуть усі тести);
 * - fill — зразок, якщо записаний, інакше живий запит і запис: дописати
 *   зразки для нового шляху, не переписуючи наявних.
 *
 * Ключ зразка — хеш усього запиту: змінився промпт чи схема — потрібен новий запис.
 *
 * `thinking` — роздуми моделі перед відповіддю. Без поля модель вирішує сама: у
 * чаті llama-server граматика відповіді для Gemma 4 дозволяє перед JSON блок
 * роздумів, і з `--reasoning off` теж, — тоді вона ~1100 токенів «думає»
 * англійською (~70% часу запиту складання, замір 19.10).
 * - "off" — лише JSON: той самий шаблон моделі (/apply-template) і /completion за схемою;
 * - "on" — роздуми ввімкнено шаблоном (`enable_thinking`): самоперевірка з ними
 *   ловить напівправдиві варіанти, яких без них не бачить (проба 20.10).
 */
export type LlmMode = "live" | "record" | "replay" | "fill";
export type LlmRequest = { system: string; user: string; schema: object; temperature: number; maxTokens?: number; thinking?: "off" | "on" };
export type LlmResult<T> = { data: T | null; raw: string; ms: number; outTokens: number };
export interface Llm {
  chatJson<T>(req: LlmRequest): Promise<LlmResult<T>>;
}

export class LlmFixtureMissing extends Error {
  constructor(public readonly key: string) {
    super(`Немає записаної відповіді ШІ ${key}: запустіть запис зразків з живою моделлю.`);
  }
}

export const fixtureKey = (req: LlmRequest): string => createHash("sha256").update(JSON.stringify(req)).digest("hex").slice(0, 24);

type Recorded = { raw: string; ms: number; outTokens: number };

export function createLlm(o: { mode: LlmMode; baseUrl: string; fixturesDir: string; timeoutMs?: number; apiKey?: string }): Llm {
  const headers = { "content-type": "application/json", ...(o.apiKey ? { authorization: `Bearer ${o.apiKey}` } : {}) };
  async function post<B>(path: string, payload: object): Promise<B> {
    // Node fetch has a separate five-minute headers deadline: AbortSignal alone
    // cannot extend it. Local generation may take longer on a slow computer.
    // Use one explicit deadline for headers and the entire response body.
    const url = new URL(`${o.baseUrl}${path}`);
    const request = url.protocol === "https:" ? httpsRequest : httpRequest;
    const payloadText = JSON.stringify(payload);
    return new Promise<B>((resolve, reject) => {
      const req = request(url, {
        method: "POST",
        headers: { ...headers, "content-length": Buffer.byteLength(payloadText) },
        signal: AbortSignal.timeout(o.timeoutMs ?? 600_000),
        agent: false,
      }, (res) => {
        res.setEncoding("utf8");
        let text = "";
        res.on("data", (chunk: string) => { text += chunk; });
        res.on("error", reject);
        res.on("end", () => {
          let body: B;
          try { body = JSON.parse(text) as B; } catch { body = {} as B; }
          const status = res.statusCode ?? 0;
          if (status < 200 || status >= 300) reject(new Error(`ШІ відповів помилкою ${status}: ${JSON.stringify(body).slice(0, 300)}`));
          else resolve(body);
        });
      });
      req.on("error", reject);
      req.end(payloadText);
    });
  }

  async function live(req: LlmRequest): Promise<Recorded> {
    const t0 = Date.now();
    const messages = [
      { role: "system", content: req.system },
      { role: "user", content: req.user },
    ];
    if (req.thinking === "off") {
      const { prompt } = await post<{ prompt: string }>("/apply-template", { messages });
      const body = await post<{ content?: string; tokens_predicted?: number; timings?: { predicted_n?: number } }>("/completion", { prompt, temperature: req.temperature, n_predict: req.maxTokens ?? 2048, seed: 42, json_schema: req.schema });
      return { raw: body.content ?? "", ms: Date.now() - t0, outTokens: body.timings?.predicted_n ?? body.tokens_predicted ?? 0 };
    }
    const body = await post<{ choices?: { message?: { content?: string } }[]; timings?: { predicted_n?: number }; usage?: { completion_tokens?: number } }>("/v1/chat/completions", {
      messages,
      temperature: req.temperature,
      max_tokens: req.maxTokens ?? 2048,
      seed: 42,
      response_format: { type: "json_schema", json_schema: { name: "out", schema: req.schema } },
      ...(req.thinking === "on" ? { chat_template_kwargs: { enable_thinking: true } } : {}),
    });
    return { raw: body.choices?.[0]?.message?.content ?? "", ms: Date.now() - t0, outTokens: body.timings?.predicted_n ?? body.usage?.completion_tokens ?? 0 };
  }

  return {
    async chatJson<T>(req: LlmRequest): Promise<LlmResult<T>> {
      const key = fixtureKey(req);
      const file = join(o.fixturesDir, `${key}.json`);
      let r: Recorded;
      if (o.mode === "replay" || (o.mode === "fill" && existsSync(file))) {
        if (!existsSync(file)) throw new LlmFixtureMissing(key);
        r = JSON.parse(readFileSync(file, "utf8")) as Recorded;
      } else {
        r = await live(req);
        if (o.mode === "record" || o.mode === "fill") {
          mkdirSync(o.fixturesDir, { recursive: true });
          writeFileSync(file, JSON.stringify({ ...r, request: req }, null, 1));
        }
      }
      let data: T | null = null;
      try {
        data = JSON.parse(r.raw) as T;
      } catch {
        data = null;
      }
      return { data, raw: r.raw, ms: r.ms, outTokens: r.outTokens };
    },
  };
}

export function llmFromEnv(): Llm {
  return createLlm({
    mode: (process.env.TESTY_LLM as LlmMode | undefined) ?? "live",
    baseUrl: process.env.TESTY_LLM_URL ?? "http://127.0.0.1:47801",
    fixturesDir: process.env.TESTY_LLM_FIXTURES ?? join(process.cwd(), "tests", "fixtures", "llm"),
    apiKey: process.env.TESTY_LLM_KEY,
  });
}
