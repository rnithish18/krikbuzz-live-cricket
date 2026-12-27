import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadEnvFiles } from "../config/env.js";
import { createLlmClient } from "../services/ai/llm.js";

describe("Phase 4 AI provider manager & root .env fallback", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("loads missing keys from root .env without overwriting cwd/.env or process.env", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "krikbuzz-env-"));
    const cwdEnv = path.join(tmpDir, "server.env");
    const rootEnv = path.join(tmpDir, "root.env");
    fs.writeFileSync(cwdEnv, "TEST_KB_SERVER_ONLY=from-server\nTEST_KB_SHARED=server-wins\n");
    fs.writeFileSync(rootEnv, "TEST_KB_ROOT_ONLY=from-root\nTEST_KB_SHARED=root-loses\nTEST_KB_PROC_WIN=root-loses\n");

    const prevServer = process.env.TEST_KB_SERVER_ONLY;
    const prevShared = process.env.TEST_KB_SHARED;
    const prevRoot = process.env.TEST_KB_ROOT_ONLY;
    const prevProc = process.env.TEST_KB_PROC_WIN;
    delete process.env.TEST_KB_SERVER_ONLY;
    delete process.env.TEST_KB_SHARED;
    delete process.env.TEST_KB_ROOT_ONLY;
    process.env.TEST_KB_PROC_WIN = "process-wins";

    try {
      const res = loadEnvFiles(cwdEnv, rootEnv);
      expect(res.loaded).toEqual(["cwd/.env", "root/.env"]);
      expect(process.env.TEST_KB_SERVER_ONLY).toBe("from-server");
      expect(process.env.TEST_KB_SHARED).toBe("server-wins");
      expect(process.env.TEST_KB_ROOT_ONLY).toBe("from-root");
      expect(process.env.TEST_KB_PROC_WIN).toBe("process-wins");
    } finally {
      if (prevServer === undefined) delete process.env.TEST_KB_SERVER_ONLY;
      else process.env.TEST_KB_SERVER_ONLY = prevServer;
      if (prevShared === undefined) delete process.env.TEST_KB_SHARED;
      else process.env.TEST_KB_SHARED = prevShared;
      if (prevRoot === undefined) delete process.env.TEST_KB_ROOT_ONLY;
      else process.env.TEST_KB_ROOT_ONLY = prevRoot;
      if (prevProc === undefined) delete process.env.TEST_KB_PROC_WIN;
      else process.env.TEST_KB_PROC_WIN = prevProc;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("returns Gemini primary response on success", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            { finishReason: "STOP", content: { parts: [{ text: "top_scorer" }] } },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    const llm = createLlmClient({
      primaryProvider: "gemini",
      fallbackProvider: "groq",
      geminiApiKey: "fake-gem-key",
      groqApiKey: "fake-groq-key",
      fetchFn: fetchMock as typeof fetch,
    });

    const out = await llm({ system: "intent", user: "top scorer?", timeoutMs: 2000 });
    expect(out?.provider).toBe("gemini");
    expect(out?.text).toBe("top_scorer");
    expect(llm.getStatus().providers.gemini.availability).toBe("healthy");
    expect(llm.getStatus().totals.fallbacks).toBe(0);
  });

  it("falls back to Groq when Gemini times out", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes("googleapis.com")) {
        return await new Promise<Response>((_, rej) => {
          init?.signal?.addEventListener("abort", () => {
            rej(new DOMException("Aborted", "AbortError"));
          });
        });
      }
      return new Response(
        JSON.stringify({
          choices: [{ finish_reason: "stop", message: { content: "score" } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const llm = createLlmClient({
      primaryProvider: "gemini",
      fallbackProvider: "groq",
      geminiApiKey: "fake-gem-key",
      groqApiKey: "fake-groq-key",
      fetchFn: fetchMock as typeof fetch,
    });

    const out = await llm({ system: "intent", user: "score?", timeoutMs: 1200 });
    expect(out?.provider).toBe("groq");
    expect(out?.text).toBe("score");
    expect(llm.getStatus().totals.fallbacks).toBe(1);
  });

  it("sanitizes invalid model HTTP 404 errors and falls back to Groq", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      if (String(url).includes("googleapis.com")) {
        return new Response("Model not found ?key=LEAK_TOKEN_XYZ", { status: 404 });
      }
      return new Response(
        JSON.stringify({
          choices: [{ finish_reason: "stop", message: { content: "ok" } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const llm = createLlmClient({
      primaryProvider: "gemini",
      fallbackProvider: "groq",
      geminiApiKey: "fake-gem-key",
      geminiModel: "nonexistent-model-xyz",
      groqApiKey: "fake-groq-key",
      fetchFn: fetchMock as typeof fetch,
    });

    const out = await llm({ system: "test", user: "ping", timeoutMs: 2000 });
    expect(out?.provider).toBe("groq");
    const statusJson = JSON.stringify(llm.getStatus());
    expect(statusJson).not.toContain("LEAK_TOKEN_XYZ");
    expect(llm.getStatus().providers.gemini.recentErrors[0]?.status).toBe(404);
  });

  it("returns null gracefully when both providers fail with 503", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const fetchMock = vi.fn(async () => new Response("down", { status: 503 }));
    const llm = createLlmClient({
      primaryProvider: "gemini",
      fallbackProvider: "groq",
      geminiApiKey: "fake-gem-key",
      groqApiKey: "fake-groq-key",
      fetchFn: fetchMock as typeof fetch,
    });

    const out = await llm({ system: "test", user: "ping", timeoutMs: 2000 });
    expect(out).toBeNull();
    expect(llm.getStatus().providers.gemini.availability).toBe("degraded");
    expect(llm.getStatus().providers.groq.availability).toBe("degraded");
  });
});
