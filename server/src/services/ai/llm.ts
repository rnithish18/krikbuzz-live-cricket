export type LlmProvider = "groq" | "gemini";

export interface LlmRequest {
  system: string;
  user: string;
  timeoutMs: number;
  maxTokens?: number;
  temperature?: number;
}

export interface LlmResponse {
  text: string;
  provider: LlmProvider;
  latencyMs: number;
}

export interface LlmStats {
  calls: number;
  rateLimited429: number;
  fallbacks: number;
  errors: number;
  cooldownUntil: Record<LlmProvider, number>;
}

export interface LlmConfig {
  groqApiKey?: string;
  groqModel?: string;
  geminiApiKey?: string;
  geminiModel?: string;
  fetchFn?: typeof fetch;
}

class HttpStatusError extends Error {
  constructor(
    public readonly provider: LlmProvider,
    public readonly status: number,
    public readonly retryAfterMs: number | null
  ) {
    super(`${provider} HTTP ${status}`);
    this.name = "HttpStatusError";
  }
}

function parseRetryAfterMs(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header.trim());
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(60_000, Math.round(seconds * 1000));
  }
  const dateMs = Date.parse(header);
  if (Number.isFinite(dateMs) && dateMs > Date.now()) {
    return Math.min(60_000, dateMs - Date.now());
  }
  return null;
}

async function callGroq(
  apiKey: string,
  model: string,
  req: LlmRequest,
  timeoutMs: number,
  fetchFn: typeof fetch
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: req.system },
          { role: "user", content: req.user },
        ],
        max_tokens: req.maxTokens ?? 128,
        temperature: req.temperature ?? 0,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new HttpStatusError(
        "groq",
        res.status,
        res.status === 429 ? parseRetryAfterMs(res.headers.get("retry-after")) : null
      );
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content;
    if (typeof content !== "string" || content.trim().length === 0) {
      throw new Error("Groq returned empty content");
    }
    return content.trim();
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(
  apiKey: string,
  model: string,
  req: LlmRequest,
  timeoutMs: number,
  fetchFn: typeof fetch
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetchFn(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: "user", parts: [{ text: req.user }] }],
        generationConfig: {
          maxOutputTokens: req.maxTokens ?? 128,
          temperature: req.temperature ?? 0,
        },
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new HttpStatusError(
        "gemini",
        res.status,
        res.status === 429 ? parseRetryAfterMs(res.headers.get("retry-after")) : null
      );
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof text !== "string" || text.trim().length === 0) {
      throw new Error("Gemini returned empty content");
    }
    return text.trim();
  } finally {
    clearTimeout(timer);
  }
}

export interface LlmClient {
  (req: LlmRequest): Promise<LlmResponse | null>;
  getStats(): LlmStats;
}

/**
 * Single LLM wrapper used across moderation, commentary, Ask, and innings summaries.
 * Groq is primary; Gemini is fallback within the same total timeout budget.
 * Exponential backoff on HTTP 429 per provider (5s -> 60s, honoring Retry-After).
 */
export function createLlmClient(config: LlmConfig): LlmClient {
  const groqKey = config.groqApiKey?.trim();
  const groqModel = config.groqModel?.trim() || "llama-3.1-8b-instant";
  const geminiKey = config.geminiApiKey?.trim();
  const geminiModel = config.geminiModel?.trim() || "gemini-2.0-flash";
  const fetchFn = config.fetchFn ?? fetch;

  const cooldownUntil: Record<LlmProvider, number> = { groq: 0, gemini: 0 };
  const backoffMs: Record<LlmProvider, number> = { groq: 5000, gemini: 5000 };
  const stats = {
    calls: 0,
    rateLimited429: 0,
    fallbacks: 0,
    errors: 0,
  };

  const record429 = (provider: LlmProvider, retryAfterMs: number | null) => {
    stats.rateLimited429 += 1;
    const delay = retryAfterMs ?? backoffMs[provider];
    cooldownUntil[provider] = Date.now() + delay;
    backoffMs[provider] = Math.min(60_000, backoffMs[provider] * 2);
    console.warn(`[llm] ${provider} returned 429; backing off for ${delay}ms.`);
  };

  const recordSuccess = (provider: LlmProvider) => {
    cooldownUntil[provider] = 0;
    backoffMs[provider] = 5000;
  };

  const fn = async (req: LlmRequest): Promise<LlmResponse | null> => {
    const start = performance.now();
    const deadline = Date.now() + Math.max(100, req.timeoutMs);

    if (!groqKey && !geminiKey) {
      return null;
    }

    let triedGroq = false;
    if (groqKey && Date.now() >= cooldownUntil.groq) {
      const remaining = deadline - Date.now();
      if (remaining > 50) {
        triedGroq = true;
        stats.calls += 1;
        try {
          const text = await callGroq(groqKey, groqModel, req, remaining, fetchFn);
          recordSuccess("groq");
          return {
            text,
            provider: "groq",
            latencyMs: Math.round(performance.now() - start),
          };
        } catch (err) {
          if (err instanceof HttpStatusError && err.status === 429) {
            record429("groq", err.retryAfterMs);
          } else {
            stats.errors += 1;
            console.warn(
              "[llm] Groq failed; trying fallback:",
              err instanceof Error ? err.message : "error"
            );
          }
        }
      }
    }

    if (geminiKey && Date.now() >= cooldownUntil.gemini) {
      const remaining = deadline - Date.now();
      if (remaining > 50) {
        if (triedGroq) stats.fallbacks += 1;
        stats.calls += 1;
        try {
          const text = await callGemini(geminiKey, geminiModel, req, remaining, fetchFn);
          recordSuccess("gemini");
          return {
            text,
            provider: "gemini",
            latencyMs: Math.round(performance.now() - start),
          };
        } catch (err) {
          if (err instanceof HttpStatusError && err.status === 429) {
            record429("gemini", err.retryAfterMs);
          } else {
            stats.errors += 1;
            console.warn(
              "[llm] Gemini failed:",
              err instanceof Error ? err.message : "error"
            );
          }
        }
      }
    }

    return null;
  };

  const client = fn as LlmClient;
  client.getStats = () => ({
    ...stats,
    cooldownUntil: { ...cooldownUntil },
  });
  return client;
}
