import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../config/env.js";
import {
  DEFAULT_FALLBACK_PROVIDER,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GROQ_MODEL,
  DEFAULT_PRIMARY_PROVIDER,
  createLlmClient,
} from "../services/ai/llm.js";

describe("AI Provider Manager defaults, reasoning params, circuit breaker & status", () => {
  it("defaults to Gemini primary (gemini-3.5-flash-lite) and Groq fallback (openai/gpt-oss-20b)", () => {
    expect(DEFAULT_PRIMARY_PROVIDER).toBe("gemini");
    expect(DEFAULT_FALLBACK_PROVIDER).toBe("groq");
    expect(DEFAULT_GEMINI_MODEL).toBe("gemini-3.5-flash-lite");
    expect(DEFAULT_GROQ_MODEL).toBe("openai/gpt-oss-20b");

    const cfg = loadConfig({
      NODE_ENV: "test",
      JWT_SECRET: "step0-jwt-secret-that-is-clearly-over-32-chars",
    });
    expect(cfg.AI_PRIMARY_PROVIDER).toBe("gemini");
    expect(cfg.AI_FALLBACK_PROVIDER).toBe("groq");
    expect(cfg.GEMINI_MODEL).toBe("gemini-3.5-flash-lite");
    expect(cfg.GROQ_MODEL).toBe("openai/gpt-oss-20b");
  });

  it("still supports reasoning Groq models (gpt-oss-20b) when configured as primary", async () => {
    let capturedBody: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          choices: [{ finish_reason: "stop", message: { content: '{"flagged":false}' } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const llm = createLlmClient({
      primaryProvider: "groq",
      fallbackProvider: "gemini",
      groqApiKey: "fake-groq-key-not-logged",
      groqModel: "openai/gpt-oss-20b",
      fetchFn: fetchMock as typeof fetch,
    });

    const res = await llm({
      system: "mod",
      user: "hello",
      timeoutMs: 1500,
      maxTokens: 20,
      reasoningEffort: "low",
    });

    expect(res?.provider).toBe("groq");
    expect(res?.model).toBe("openai/gpt-oss-20b");
    expect(capturedBody!["max_completion_tokens"]).toBe(320);
    expect(capturedBody!["reasoning_effort"]).toBe("low");
    expect(capturedBody!["reasoning_format"]).toBe("hidden");
  });

  it("logs sanitized errors, opens circuit after 3 failures, falls back to Groq, and never leaks secrets", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    let geminiCalls = 0;
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const target = String(url);
      if (target.includes("googleapis.com")) {
        geminiCalls += 1;
        return new Response("upstream 500 error ?key=SECRET_GEMINI_LEAK", { status: 500 });
      }
      return new Response(
        JSON.stringify({
          choices: [{ finish_reason: "stop", message: { content: '{"flagged":false}' } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const llm = createLlmClient({
      primaryProvider: "gemini",
      fallbackProvider: "groq",
      geminiApiKey: "SECRET_GEMINI_SHOULD_NOT_APPEAR",
      groqApiKey: "SECRET_GROQ_SHOULD_NOT_APPEAR",
      fetchFn: fetchMock as typeof fetch,
    });

    // First 3 failures open Gemini circuit while Groq fulfills every call.
    for (let i = 0; i < 4; i++) {
      const res = await llm({ system: "mod", user: "hi", timeoutMs: 2000, maxTokens: 120 });
      expect(res?.provider).toBe("groq");
    }

    // 4th call must skip Gemini entirely because circuit is open!
    expect(geminiCalls).toBe(3);

    const status = llm.getStatus();
    expect(status.primaryProvider).toBe("gemini");
    expect(status.fallbackProvider).toBe("groq");
    expect(status.providers.gemini.availability).toBe("cooldown");
    expect(status.providers.gemini.circuitOpenUntil).toBeGreaterThan(Date.now());
    expect(status.providers.groq.availability).toBe("healthy");
    expect(status.providers.groq.lastSuccessAt).not.toBeNull();
    const statusJson = JSON.stringify(status);
    expect(statusJson).not.toContain("SECRET_GEMINI_SHOULD_NOT_APPEAR");
    expect(statusJson).not.toContain("SECRET_GROQ_SHOULD_NOT_APPEAR");
    expect(statusJson).not.toContain("SECRET_GEMINI_LEAK");

    errSpy.mockRestore();
    warnSpy.mockRestore();
  });
});
