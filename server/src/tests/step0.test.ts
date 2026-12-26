import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../config/env.js";
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GROQ_MODEL,
  createLlmClient,
} from "../services/ai/llm.js";

describe("Step 0 AI model defaults, reasoning parameters, and error logging", () => {
  it("defaults to openai/gpt-oss-20b on Groq and gemini-3.5-flash-lite on Gemini", () => {
    expect(DEFAULT_GROQ_MODEL).toBe("openai/gpt-oss-20b");
    expect(DEFAULT_GEMINI_MODEL).toBe("gemini-3.5-flash-lite");

    const cfg = loadConfig({
      NODE_ENV: "test",
      JWT_SECRET: "step0-jwt-secret-that-is-clearly-over-32-chars",
    });
    expect(cfg.GROQ_MODEL).toBe("openai/gpt-oss-20b");
    expect(cfg.GEMINI_MODEL).toBe("gemini-3.5-flash-lite");
  });

  it("sends reasoning_effort=low, reasoning_format=hidden, and max_completion_tokens>=320 for gpt-oss-20b", async () => {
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
      groqApiKey: "fake-groq-key-not-logged",
      fetchFn: fetchMock as typeof fetch,
    });

    const res = await llm({
      system: "mod",
      user: "hello",
      timeoutMs: 1500,
      maxTokens: 20, // caller asks for 20 -> reasoning floor must lift to 320!
      reasoningEffort: "low",
    });

    expect(res?.provider).toBe("groq");
    expect(res?.model).toBe("openai/gpt-oss-20b");
    expect(capturedBody).not.toBeNull();
    expect(capturedBody!["model"]).toBe("openai/gpt-oss-20b");
    expect(capturedBody!["max_completion_tokens"]).toBe(320);
    expect(capturedBody!["max_tokens"]).toBeUndefined();
    expect(capturedBody!["reasoning_effort"]).toBe("low");
    expect(capturedBody!["reasoning_format"]).toBe("hidden");
    expect(capturedBody!["include_reasoning"]).toBeUndefined();
  });

  it("logs clear Groq errors (including finish_reason on empty content) and sends thinkingLevel=minimal to Gemini 3.5 Flash-Lite", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    let geminiBody: Record<string, unknown> | null = null;
    let geminiUrl = "";
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      if (target.includes("groq.com")) {
        // Simulate reasoning exhausting completion tokens -> empty content
        return new Response(
          JSON.stringify({
            choices: [{ finish_reason: "length", message: { content: "" } }],
            usage: { completion_tokens: 320, completion_tokens_details: { reasoning_tokens: 320 } },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      geminiUrl = target;
      geminiBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: "STOP",
              content: {
                parts: [
                  { text: "internal thought", thought: true },
                  { text: '{"flagged":false}' },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const llm = createLlmClient({
      groqApiKey: "SECRET_GROQ_SHOULD_NOT_APPEAR",
      geminiApiKey: "SECRET_GEMINI_SHOULD_NOT_APPEAR",
      fetchFn: fetchMock as typeof fetch,
    });

    const res = await llm({ system: "mod", user: "hi", timeoutMs: 2000, maxTokens: 320 });
    expect(res?.provider).toBe("gemini");
    expect(res?.model).toBe("gemini-3.5-flash-lite");
    expect(res?.text).toBe('{"flagged":false}'); // thought part skipped!
    expect(geminiUrl).toContain("models/gemini-3.5-flash-lite:generateContent");
    const genCfg = geminiBody!["generationConfig"] as Record<string, unknown>;
    expect(genCfg["thinkingConfig"]).toEqual({ thinkingLevel: "minimal" });

    const errorLogs = errSpy.mock.calls.map((c) => c.join(" ")).join("\n");
    const warnLogs = warnSpy.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(errorLogs).toContain("finish_reason=length");
    expect(errorLogs).toContain("reasoning_tokens=320");
    expect(warnLogs).toContain("Falling back from groq (openai/gpt-oss-20b) to gemini (gemini-3.5-flash-lite)");
    // Secrets never logged!
    expect(errorLogs + warnLogs).not.toContain("SECRET_GROQ_SHOULD_NOT_APPEAR");
    expect(errorLogs + warnLogs).not.toContain("SECRET_GEMINI_SHOULD_NOT_APPEAR");

    errSpy.mockRestore();
    warnSpy.mockRestore();
  });
});
