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

export interface LlmConfig {
  groqApiKey?: string;
  groqModel?: string;
  geminiApiKey?: string;
  geminiModel?: string;
  fetchFn?: typeof fetch;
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
      throw new Error(`Groq HTTP ${res.status}`);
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
      throw new Error(`Gemini HTTP ${res.status}`);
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

export type LlmClient = (req: LlmRequest) => Promise<LlmResponse | null>;

/**
 * Single LLM wrapper used across moderation, commentary, Ask, and innings summaries.
 * Groq is primary; Gemini is fallback within the same total timeout budget.
 */
export function createLlmClient(config: LlmConfig): LlmClient {
  const groqKey = config.groqApiKey?.trim();
  const groqModel = config.groqModel?.trim() || "llama-3.1-8b-instant";
  const geminiKey = config.geminiApiKey?.trim();
  const geminiModel = config.geminiModel?.trim() || "gemini-2.0-flash";
  const fetchFn = config.fetchFn ?? fetch;

  return async (req: LlmRequest): Promise<LlmResponse | null> => {
    const start = performance.now();
    const deadline = Date.now() + Math.max(100, req.timeoutMs);

    if (!groqKey && !geminiKey) {
      return null;
    }

    if (groqKey) {
      const remaining = deadline - Date.now();
      if (remaining > 50) {
        try {
          const text = await callGroq(groqKey, groqModel, req, remaining, fetchFn);
          return {
            text,
            provider: "groq",
            latencyMs: Math.round(performance.now() - start),
          };
        } catch (err) {
          console.warn(
            "[llm] Groq failed; trying fallback:",
            err instanceof Error ? err.message : "error"
          );
        }
      }
    }

    if (geminiKey) {
      const remaining = deadline - Date.now();
      if (remaining > 50) {
        try {
          const text = await callGemini(geminiKey, geminiModel, req, remaining, fetchFn);
          return {
            text,
            provider: "gemini",
            latencyMs: Math.round(performance.now() - start),
          };
        } catch (err) {
          console.warn(
            "[llm] Gemini failed:",
            err instanceof Error ? err.message : "error"
          );
        }
      }
    }

    return null;
  };
}
