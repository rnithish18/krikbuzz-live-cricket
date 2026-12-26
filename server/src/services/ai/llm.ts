export type LlmProvider = "groq" | "gemini";
export type ReasoningEffort = "low" | "medium" | "high";

export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b";
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export interface LlmRequest {
  system: string;
  user: string;
  timeoutMs: number;
  maxTokens?: number;
  temperature?: number;
  reasoningEffort?: ReasoningEffort;
}

export interface LlmResponse {
  text: string;
  provider: LlmProvider;
  model: string;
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
    public readonly model: string,
    public readonly status: number,
    public readonly retryAfterMs: number | null,
    public readonly detail: string
  ) {
    super(
      `${provider} HTTP ${status} (model=${model})${detail ? `: ${detail}` : ""}`
    );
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

async function readErrorSnippet(res: Response): Promise<string> {
  try {
    const raw = await res.text();
    return raw.replace(/\s+/g, " ").trim().slice(0, 240);
  } catch {
    return "";
  }
}

function isReasoningGroqModel(model: string): boolean {
  return /gpt-oss|qwen3|deepseek-r1|qwq/i.test(model);
}

function isGemini3Model(model: string): boolean {
  return /^gemini-3/i.test(model);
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
  const reasoningModel = isReasoningGroqModel(model);

  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: "system", content: req.system },
      { role: "user", content: req.user },
    ],
    temperature: req.temperature ?? 0,
  };

  if (reasoningModel) {
    // Reasoning models count internal reasoning tokens against max_completion_tokens.
    // Enforce >= 320 token floor so replies are not cut off empty by chain-of-thought.
    body.max_completion_tokens = Math.max(req.maxTokens ?? 320, 320);
    body.reasoning_effort = req.reasoningEffort ?? "low";
    body.reasoning_format = "hidden";
  } else {
    body.max_tokens = req.maxTokens ?? 256;
  }

  try {
    const res = await fetchFn("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const detail = await readErrorSnippet(res);
      throw new HttpStatusError(
        "groq",
        model,
        res.status,
        res.status === 429 ? parseRetryAfterMs(res.headers.get("retry-after")) : null,
        detail
      );
    }
    const json = (await res.json()) as {
      choices?: Array<{
        finish_reason?: string | null;
        message?: { content?: string | null };
      }>;
      usage?: {
        completion_tokens?: number;
        completion_tokens_details?: { reasoning_tokens?: number };
      };
    };
    const choice = json.choices?.[0];
    const content = choice?.message?.content;
    if (typeof content !== "string" || content.trim().length === 0) {
      const reason = choice?.finish_reason ?? "unknown";
      const compTok = json.usage?.completion_tokens ?? "n/a";
      const rTok = json.usage?.completion_tokens_details?.reasoning_tokens ?? "n/a";
      throw new Error(
        `Groq returned empty content (model=${model}, finish_reason=${reason}, completion_tokens=${compTok}, reasoning_tokens=${rTok})`
      );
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

  const generationConfig: Record<string, unknown> = {
    maxOutputTokens: Math.max(req.maxTokens ?? 256, 256),
    temperature: req.temperature ?? 0,
  };
  if (isGemini3Model(model)) {
    // Keep Gemini 3.x Flash-Lite thinking minimal for low-latency moderation/classification.
    generationConfig.thinkingConfig = { thinkingLevel: "minimal" };
  }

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
        generationConfig,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const detail = await readErrorSnippet(res);
      throw new HttpStatusError(
        "gemini",
        model,
        res.status,
        res.status === 429 ? parseRetryAfterMs(res.headers.get("retry-after")) : null,
        detail
      );
    }
    const json = (await res.json()) as {
      candidates?: Array<{
        finishReason?: string;
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>;
    };
    const candidate = json.candidates?.[0];
    const textPart = candidate?.content?.parts?.find(
      (p) => !p.thought && typeof p.text === "string" && p.text.trim().length > 0
    );
    if (!textPart?.text) {
      throw new Error(
        `Gemini returned empty content (model=${model}, finishReason=${candidate?.finishReason ?? "unknown"})`
      );
    }
    return textPart.text.trim();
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
 * Groq (openai/gpt-oss-20b) is primary; Gemini (gemini-3.5-flash-lite) is fallback within the same timeout budget.
 * Exponential backoff on HTTP 429 per provider (5s -> 60s, honoring Retry-After).
 */
export function createLlmClient(config: LlmConfig): LlmClient {
  const groqKey = config.groqApiKey?.trim();
  const groqModel = config.groqModel?.trim() || DEFAULT_GROQ_MODEL;
  const geminiKey = config.geminiApiKey?.trim();
  const geminiModel = config.geminiModel?.trim() || DEFAULT_GEMINI_MODEL;
  const fetchFn = config.fetchFn ?? fetch;

  if (!groqKey && !geminiKey) {
    console.warn(
      "[llm] No GROQ_API_KEY or GEMINI_API_KEY configured; LLM calls will return null and fall back deterministically."
    );
  }

  const cooldownUntil: Record<LlmProvider, number> = { groq: 0, gemini: 0 };
  const backoffMs: Record<LlmProvider, number> = { groq: 5000, gemini: 5000 };
  const stats = {
    calls: 0,
    rateLimited429: 0,
    fallbacks: 0,
    errors: 0,
  };

  const record429 = (
    provider: LlmProvider,
    model: string,
    retryAfterMs: number | null,
    detail: string
  ) => {
    stats.rateLimited429 += 1;
    const delay = retryAfterMs ?? backoffMs[provider];
    cooldownUntil[provider] = Date.now() + delay;
    backoffMs[provider] = Math.min(60_000, backoffMs[provider] * 2);
    console.error(
      `[llm] ${provider} HTTP 429 (model=${model}); backing off for ${delay}ms.${detail ? ` Detail: ${detail}` : ""}`
    );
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
    let groqFailReason = "";
    if (groqKey) {
      const cooldownLeft = cooldownUntil.groq - Date.now();
      if (cooldownLeft > 0) {
        groqFailReason = `429 cooldown (${cooldownLeft}ms left)`;
        console.warn(`[llm] Skipping groq (model=${groqModel}): ${groqFailReason}.`);
      } else {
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
              model: groqModel,
              latencyMs: Math.round(performance.now() - start),
            };
          } catch (err) {
            if (err instanceof HttpStatusError && err.status === 429) {
              groqFailReason = `HTTP 429`;
              record429("groq", groqModel, err.retryAfterMs, err.detail);
            } else {
              stats.errors += 1;
              groqFailReason = err instanceof Error ? err.message : String(err);
              console.error(`[llm] groq error (model=${groqModel}): ${groqFailReason}`);
            }
          }
        }
      }
    }

    if (geminiKey) {
      const cooldownLeft = cooldownUntil.gemini - Date.now();
      if (cooldownLeft > 0) {
        console.warn(
          `[llm] Skipping gemini (model=${geminiModel}): 429 cooldown (${cooldownLeft}ms left).`
        );
      } else {
        const remaining = deadline - Date.now();
        if (remaining > 50) {
          if (triedGroq || groqFailReason) {
            stats.fallbacks += 1;
            console.warn(
              `[llm] Falling back from groq (${groqModel}) to gemini (${geminiModel}) after: ${groqFailReason}`
            );
          }
          stats.calls += 1;
          try {
            const text = await callGemini(geminiKey, geminiModel, req, remaining, fetchFn);
            recordSuccess("gemini");
            return {
              text,
              provider: "gemini",
              model: geminiModel,
              latencyMs: Math.round(performance.now() - start),
            };
          } catch (err) {
            if (err instanceof HttpStatusError && err.status === 429) {
              record429("gemini", geminiModel, err.retryAfterMs, err.detail);
            } else {
              stats.errors += 1;
              const msg = err instanceof Error ? err.message : String(err);
              console.error(`[llm] gemini error (model=${geminiModel}): ${msg}`);
            }
          }
        } else {
          console.error(
            `[llm] Skipping gemini fallback (model=${geminiModel}): timeout budget exhausted (${remaining}ms left).`
          );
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
