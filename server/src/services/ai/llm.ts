export type LlmProvider = "groq" | "gemini";
export type LlmFallbackSetting = LlmProvider | "none";
export type ReasoningEffort = "low" | "medium" | "high";
export type ProviderAvailability =
  | "healthy"
  | "degraded"
  | "cooldown"
  | "unconfigured";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b";
export const DEFAULT_PRIMARY_PROVIDER: LlmProvider = "gemini";
export const DEFAULT_FALLBACK_PROVIDER: LlmFallbackSetting = "groq";

const CIRCUIT_FAILURE_THRESHOLD = 3;
const CIRCUIT_BASE_MS = 30_000;
const CIRCUIT_MAX_MS = 120_000;
const MAX_RECENT_ERRORS = 10;

export interface LlmRequest {
  system: string;
  user: string;
  timeoutMs: number;
  maxTokens?: number;
  temperature?: number;
  reasoningEffort?: ReasoningEffort;
  preferredProvider?: LlmProvider;
}

export interface LlmResponse {
  text: string;
  provider: LlmProvider;
  model: string;
  latencyMs: number;
}

export interface ProviderErrorEntry {
  at: string;
  status?: number;
  message: string;
}

export interface ProviderHealthSnapshot {
  provider: LlmProvider;
  configured: boolean;
  model: string;
  availability: ProviderAvailability;
  calls: number;
  successes: number;
  errors: number;
  rateLimited429: number;
  consecutiveFailures: number;
  cooldownUntil: number;
  circuitOpenUntil: number;
  lastSuccessAt: string | null;
  recentErrors: ProviderErrorEntry[];
}

export interface LlmStats {
  calls: number;
  rateLimited429: number;
  fallbacks: number;
  errors: number;
  cooldownUntil: Record<LlmProvider, number>;
}

export interface LlmStatusSnapshot {
  primaryProvider: LlmProvider;
  fallbackProvider: LlmFallbackSetting;
  providers: Record<LlmProvider, ProviderHealthSnapshot>;
  totals: {
    calls: number;
    fallbacks: number;
    errors: number;
    rateLimited429: number;
  };
}

export interface LlmConfig {
  primaryProvider?: LlmProvider;
  fallbackProvider?: LlmFallbackSetting;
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

function sanitizeErrorMessage(msg: string): string {
  return msg
    .replace(/([?&]key=)[^&\s]+/gi, "$1[REDACTED]")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[REDACTED]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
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
    return sanitizeErrorMessage(raw);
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

function isGemini25Model(model: string): boolean {
  return /^gemini-2\.5/i.test(model);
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
    generationConfig.thinkingConfig = { thinkingLevel: "minimal" };
  } else if (isGemini25Model(model) && /flash/i.test(model)) {
    // Low-latency default for Gemini 2.5 Flash so moderation and short commentary stay snappy.
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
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
  getStatus(): LlmStatusSnapshot;
}

interface InternalProviderState {
  configured: boolean;
  key: string;
  model: string;
  calls: number;
  successes: number;
  errors: number;
  rateLimited429: number;
  consecutiveFailures: number;
  cooldownUntil: number;
  backoffMs: number;
  circuitOpenUntil: number;
  circuitBackoffMs: number;
  lastSuccessAt: string | null;
  recentErrors: ProviderErrorEntry[];
}

/**
 * Unified AI Provider Manager with configurable primary/fallback providers,
 * per-provider HTTP 429 exponential backoff, circuit breaker, and sanitized health telemetry.
 * Default: Gemini primary (gemini-2.5-flash) -> Groq fallback (llama-3.3-70b-versatile).
 */
export function createLlmClient(config: LlmConfig): LlmClient {
  const fetchFn = config.fetchFn ?? fetch;
  const primaryProvider: LlmProvider =
    config.primaryProvider ?? DEFAULT_PRIMARY_PROVIDER;
  const fallbackProvider: LlmFallbackSetting =
    config.fallbackProvider ?? DEFAULT_FALLBACK_PROVIDER;

  const states: Record<LlmProvider, InternalProviderState> = {
    gemini: {
      configured: Boolean(config.geminiApiKey?.trim()),
      key: config.geminiApiKey?.trim() ?? "",
      model: config.geminiModel?.trim() || DEFAULT_GEMINI_MODEL,
      calls: 0,
      successes: 0,
      errors: 0,
      rateLimited429: 0,
      consecutiveFailures: 0,
      cooldownUntil: 0,
      backoffMs: 5000,
      circuitOpenUntil: 0,
      circuitBackoffMs: CIRCUIT_BASE_MS,
      lastSuccessAt: null,
      recentErrors: [],
    },
    groq: {
      configured: Boolean(config.groqApiKey?.trim()),
      key: config.groqApiKey?.trim() ?? "",
      model: config.groqModel?.trim() || DEFAULT_GROQ_MODEL,
      calls: 0,
      successes: 0,
      errors: 0,
      rateLimited429: 0,
      consecutiveFailures: 0,
      cooldownUntil: 0,
      backoffMs: 5000,
      circuitOpenUntil: 0,
      circuitBackoffMs: CIRCUIT_BASE_MS,
      lastSuccessAt: null,
      recentErrors: [],
    },
  };

  if (!states.gemini.configured && !states.groq.configured) {
    console.warn(
      "[llm] No GEMINI_API_KEY or GROQ_API_KEY configured; LLM calls will return null and fall back deterministically."
    );
  }

  let totalFallbacks = 0;

  const pushError = (st: InternalProviderState, message: string, status?: number) => {
    st.recentErrors.push({
      at: new Date().toISOString(),
      ...(status !== undefined ? { status } : {}),
      message: sanitizeErrorMessage(message),
    });
    if (st.recentErrors.length > MAX_RECENT_ERRORS) {
      st.recentErrors.shift();
    }
  };

  const record429 = (
    provider: LlmProvider,
    retryAfterMs: number | null,
    detail: string
  ) => {
    const st = states[provider];
    st.rateLimited429 += 1;
    const delay = retryAfterMs ?? st.backoffMs;
    st.cooldownUntil = Date.now() + delay;
    st.backoffMs = Math.min(60_000, st.backoffMs * 2);
    pushError(st, `HTTP 429 cooldown ${delay}ms: ${detail}`, 429);
    console.error(
      `[llm] ${provider} HTTP 429 (model=${st.model}); backing off for ${delay}ms.${detail ? ` Detail: ${detail}` : ""}`
    );
  };

  const recordFailure = (provider: LlmProvider, err: unknown) => {
    const st = states[provider];
    st.errors += 1;
    st.consecutiveFailures += 1;
    const status = err instanceof HttpStatusError ? err.status : undefined;
    const msg = err instanceof Error ? err.message : String(err);
    pushError(st, msg, status);

    if (st.consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) {
      const openMs = st.circuitBackoffMs;
      st.circuitOpenUntil = Date.now() + openMs;
      st.circuitBackoffMs = Math.min(CIRCUIT_MAX_MS, st.circuitBackoffMs * 2);
      console.error(
        `[llm] Circuit OPEN for ${provider} (model=${st.model}) for ${openMs}ms after ${st.consecutiveFailures} consecutive failures.`
      );
    }
    console.error(`[llm] ${provider} error (model=${st.model}): ${sanitizeErrorMessage(msg)}`);
    return sanitizeErrorMessage(msg);
  };

  const recordSuccess = (provider: LlmProvider) => {
    const st = states[provider];
    st.successes += 1;
    st.consecutiveFailures = 0;
    st.cooldownUntil = 0;
    st.backoffMs = 5000;
    st.circuitOpenUntil = 0;
    st.circuitBackoffMs = CIRCUIT_BASE_MS;
    st.lastSuccessAt = new Date().toISOString();
  };

  const getOrder = (preferred?: LlmProvider): LlmProvider[] => {
    const order: LlmProvider[] = [];
    const first = preferred ?? primaryProvider;
    order.push(first);
    if (fallbackProvider !== "none" && fallbackProvider !== first) {
      order.push(fallbackProvider);
    } else if (preferred && primaryProvider !== preferred && !order.includes(primaryProvider)) {
      order.push(primaryProvider);
    }
    return order;
  };

  const invokeProvider = (
    provider: LlmProvider,
    req: LlmRequest,
    remainingMs: number
  ) => {
    const st = states[provider];
    return provider === "groq"
      ? callGroq(st.key, st.model, req, remainingMs, fetchFn)
      : callGemini(st.key, st.model, req, remainingMs, fetchFn);
  };

  const fn = async (req: LlmRequest): Promise<LlmResponse | null> => {
    const start = performance.now();
    const deadline = Date.now() + Math.max(100, req.timeoutMs);

    if (!states.gemini.configured && !states.groq.configured) {
      return null;
    }

    const order = getOrder(req.preferredProvider);
    let prevFailReason = "";
    let prevProvider: LlmProvider | null = null;

    for (let i = 0; i < order.length; i += 1) {
      const provider = order[i]!;
      const st = states[provider];
      if (!st.configured) {
        if (!prevFailReason) {
          prevProvider = provider;
          prevFailReason = "not configured";
        }
        continue;
      }

      const now = Date.now();
      if (st.cooldownUntil > now) {
        const left = st.cooldownUntil - now;
        console.warn(`[llm] Skipping ${provider} (model=${st.model}): 429 cooldown (${left}ms left).`);
        prevProvider = provider;
        prevFailReason = `429 cooldown (${left}ms left)`;
        continue;
      }
      if (st.circuitOpenUntil > now) {
        const left = st.circuitOpenUntil - now;
        console.warn(`[llm] Skipping ${provider} (model=${st.model}): circuit open (${left}ms left).`);
        prevProvider = provider;
        prevFailReason = `circuit open (${left}ms left)`;
        continue;
      }

      const remaining = deadline - Date.now();
      if (remaining <= 50) {
        console.error(
          `[llm] Skipping ${provider} fallback (model=${st.model}): timeout budget exhausted (${remaining}ms left).`
        );
        continue;
      }

      // Reserve 40% of the remaining timeout budget if an eligible fallback provider follows,
      // so a stalled primary never starves fallback execution.
      const hasEligibleFallback = order.slice(i + 1).some((next) => {
        const ns = states[next];
        return ns.configured && ns.cooldownUntil <= now && ns.circuitOpenUntil <= now;
      });
      const attemptTimeoutMs = hasEligibleFallback
        ? Math.max(300, Math.floor(remaining * 0.6))
        : remaining;

      if (prevProvider && prevProvider !== provider && prevFailReason) {
        totalFallbacks += 1;
        console.warn(
          `[llm] Falling back from ${prevProvider} (${states[prevProvider].model}) to ${provider} (${st.model}) after: ${prevFailReason}`
        );
      }

      st.calls += 1;
      try {
        const text = await invokeProvider(provider, req, attemptTimeoutMs);
        recordSuccess(provider);
        return {
          text,
          provider,
          model: st.model,
          latencyMs: Math.round(performance.now() - start),
        };
      } catch (err) {
        if (err instanceof HttpStatusError && err.status === 429) {
          record429(provider, err.retryAfterMs, err.detail);
          prevProvider = provider;
          prevFailReason = "HTTP 429";
        } else {
          prevFailReason = recordFailure(provider, err);
          prevProvider = provider;
        }
      }
    }

    return null;
  };

  const client = fn as LlmClient;
  client.getStats = () => ({
    calls: states.gemini.calls + states.groq.calls,
    rateLimited429: states.gemini.rateLimited429 + states.groq.rateLimited429,
    fallbacks: totalFallbacks,
    errors: states.gemini.errors + states.groq.errors,
    cooldownUntil: {
      gemini: states.gemini.cooldownUntil,
      groq: states.groq.cooldownUntil,
    },
  });

  client.getStatus = (): LlmStatusSnapshot => {
    const now = Date.now();
    const snap = (provider: LlmProvider): ProviderHealthSnapshot => {
      const st = states[provider];
      let availability: ProviderAvailability = "healthy";
      if (!st.configured) availability = "unconfigured";
      else if (st.cooldownUntil > now || st.circuitOpenUntil > now) availability = "cooldown";
      else if (st.consecutiveFailures > 0) availability = "degraded";
      return {
        provider,
        configured: st.configured,
        model: st.model,
        availability,
        calls: st.calls,
        successes: st.successes,
        errors: st.errors,
        rateLimited429: st.rateLimited429,
        consecutiveFailures: st.consecutiveFailures,
        cooldownUntil: st.cooldownUntil,
        circuitOpenUntil: st.circuitOpenUntil,
        lastSuccessAt: st.lastSuccessAt,
        recentErrors: [...st.recentErrors],
      };
    };

    return {
      primaryProvider,
      fallbackProvider,
      providers: {
        gemini: snap("gemini"),
        groq: snap("groq"),
      },
      totals: {
        calls: states.gemini.calls + states.groq.calls,
        fallbacks: totalFallbacks,
        errors: states.gemini.errors + states.groq.errors,
        rateLimited429: states.gemini.rateLimited429 + states.groq.rateLimited429,
      },
    };
  };

  return client;
}
