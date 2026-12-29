import { createServer, type Server } from "node:http";
import { afterEach, expect, test } from "vitest";

import { createLlm } from "@/lib/llm/client";

let server: Server;
let base: string;
let delay = 0;
let flushHeaders = false;
let status = 200;
let receivedBody: Record<string, unknown>;
let receivedAuth: string | undefined;
const req = { system: "s", user: "u", schema: { type: "object" }, temperature: 0 };

async function listen() {
  server = createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => { body += chunk; });
    req.on("end", () => {
      receivedBody = body ? JSON.parse(body) : {};
      receivedAuth = req.headers.authorization;
      res.setHeader("content-type", "application/json");
      res.statusCode = status;
      if (flushHeaders) res.flushHeaders();
      setTimeout(() => res.end(JSON.stringify(status === 200 ? { choices: [{ message: { content: '{"ok":true}' } }] } : { error: "busy" })), delay);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
}

afterEach(async () => {
  delay = 0;
  flushHeaders = false;
  status = 200;
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test("the configured LLM deadline survives a shorter process-wide fetch headers deadline", async () => {
  await listen();
  // Initialise Node's built-in fetch dispatcher. Scale its five-minute deadline
  // down for the real HTTP regression without a five-minute test.
  await fetch(base, { method: "POST" });
  const key = Symbol.for("undici.globalDispatcher.1");
  type Dispatcher = { dispatch(options: object, handler: unknown): unknown };
  const globals = globalThis as unknown as Record<symbol, Dispatcher>;
  const original = globals[key];
  expect(original?.dispatch).toBeTypeOf("function");
  globals[key] = { dispatch: (options, handler) => original.dispatch({ ...options, headersTimeout: 1 }, handler) };
  delay = 1500; // Undici's timer checks headers at roughly one-second intervals.
  try {
    const llm = createLlm({ mode: "live", baseUrl: base, fixturesDir: "/unused", timeoutMs: 4000 });
    await expect(llm.chatJson(req)).resolves.toMatchObject({ data: { ok: true } });
  } finally {
    globals[key] = original;
  }
});

test("a model that does not respond is still cancelled by the configured deadline", async () => {
  await listen();
  delay = 1000;
  const llm = createLlm({ mode: "live", baseUrl: base, fixturesDir: "/unused", timeoutMs: 30 });
  await expect(llm.chatJson(req)).rejects.toThrow();
});

test("the deadline also cancels a response whose headers arrived but body stalls", async () => {
  await listen();
  delay = 1000;
  flushHeaders = true;
  const llm = createLlm({ mode: "live", baseUrl: base, fixturesDir: "/unused", timeoutMs: 50 });
  await expect(llm.chatJson(req)).rejects.toThrow();
});

test("posts Ukrainian JSON and authentication intact, and surfaces HTTP errors", async () => {
  await listen();
  const llm = createLlm({ mode: "live", baseUrl: base, fixturesDir: "/unused", apiKey: "test-key" });
  await expect(llm.chatJson({ ...req, user: "Дихальні шляхи: ґ, є, і, ї" })).resolves.toMatchObject({ data: { ok: true } });
  expect((receivedBody.messages as { content: string }[])[1].content).toBe("Дихальні шляхи: ґ, є, і, ї");
  expect(receivedAuth).toBe("Bearer test-key");
  status = 503;
  await expect(llm.chatJson(req)).rejects.toThrow('ШІ відповів помилкою 503: {"error":"busy"}');
});
