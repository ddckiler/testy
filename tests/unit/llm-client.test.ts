import { createServer, type Server } from "node:http";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { createLlm, LlmFixtureMissing, type LlmRequest } from "@/lib/llm/client";

let server: Server;
let base = "";
let lastBody: Record<string, unknown> = {};
let reply = '{"ok":true}';
let paths: string[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      paths.push(req.url ?? "");
      lastBody = JSON.parse(body);
      // Як llama-server: шаблон моделі для повідомлень і відповідь /completion.
      if (req.url === "/apply-template") return res.end(JSON.stringify({ prompt: `<|turn>system\n${(lastBody.messages as { content: string }[]).map((m) => m.content).join("|")}<|turn>model\n` }));
      if (req.url === "/completion") return res.end(JSON.stringify({ content: reply, tokens_predicted: 9, timings: { predicted_n: 9 } }));
      res.end(JSON.stringify({ choices: [{ message: { content: reply } }], timings: { predicted_n: 7 } }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const req: LlmRequest = { system: "s", user: "u", schema: { type: "object" }, temperature: 0 };

describe("llm client", () => {
  test("live posts json_schema and parses content", async () => {
    reply = '{"ok":true}';
    const r = await createLlm({ mode: "live", baseUrl: base, fixturesDir: mkdtempSync(join(tmpdir(), "llm-")) }).chatJson<{ ok: boolean }>(req);
    expect(r.data).toEqual({ ok: true });
    expect(r.outTokens).toBe(7);
    expect(lastBody.response_format).toEqual({ type: "json_schema", json_schema: { name: "out", schema: { type: "object" } } });
    expect(lastBody.messages).toEqual([{ role: "system", content: "s" }, { role: "user", content: "u" }]);
  });

  test("thinking off renders the model's own template and asks /completion for JSON only", async () => {
    reply = '{"ok":true}';
    paths = [];
    const r = await createLlm({ mode: "live", baseUrl: base, fixturesDir: mkdtempSync(join(tmpdir(), "llm-")) }).chatJson<{ ok: boolean }>({ ...req, thinking: "off", maxTokens: 900 });
    expect(paths).toEqual(["/apply-template", "/completion"]);
    expect(lastBody).toEqual({ prompt: "<|turn>system\ns|u<|turn>model\n", temperature: 0, n_predict: 900, seed: 42, json_schema: { type: "object" } });
    expect(r.data).toEqual({ ok: true });
    expect(r.outTokens).toBe(9);
  });

  test("thinking on asks the chat template to think; no field leaves it to the model", async () => {
    const llm = createLlm({ mode: "live", baseUrl: base, fixturesDir: mkdtempSync(join(tmpdir(), "llm-")) });
    await llm.chatJson({ ...req, thinking: "on" });
    expect(lastBody.chat_template_kwargs).toEqual({ enable_thinking: true });
    await llm.chatJson(req);
    expect(lastBody.chat_template_kwargs).toBeUndefined();
  });

  test("record writes fixture and replay reads it without network", async () => {
    const dir = mkdtempSync(join(tmpdir(), "llm-"));
    reply = '{"n":1}';
    await createLlm({ mode: "record", baseUrl: base, fixturesDir: dir }).chatJson(req);
    expect(readdirSync(dir)).toHaveLength(1);
    const r = await createLlm({ mode: "replay", baseUrl: "http://127.0.0.1:1", fixturesDir: dir }).chatJson<{ n: number }>(req);
    expect(r.data).toEqual({ n: 1 });
  });

  test("fill replays what is recorded and records only what is missing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "llm-"));
    reply = '{"n":1}';
    await createLlm({ mode: "record", baseUrl: base, fixturesDir: dir }).chatJson(req);
    reply = '{"n":2}';
    const fill = createLlm({ mode: "fill", baseUrl: base, fixturesDir: dir });
    expect((await fill.chatJson<{ n: number }>(req)).data).toEqual({ n: 1 });
    expect((await fill.chatJson<{ n: number }>({ ...req, user: "інше" })).data).toEqual({ n: 2 });
    expect(readdirSync(dir)).toHaveLength(2);
  });

  test("replay throws LlmFixtureMissing", async () => {
    await expect(createLlm({ mode: "replay", baseUrl: base, fixturesDir: mkdtempSync(join(tmpdir(), "llm-")) }).chatJson(req)).rejects.toBeInstanceOf(LlmFixtureMissing);
  });

  test("broken JSON gives data null and raw", async () => {
    reply = '{"questions": [';
    const r = await createLlm({ mode: "live", baseUrl: base, fixturesDir: mkdtempSync(join(tmpdir(), "llm-")) }).chatJson(req);
    expect(r.data).toBeNull();
    expect(r.raw).toBe('{"questions": [');
  });
});
