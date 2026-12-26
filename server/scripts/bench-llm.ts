import "dotenv/config";
import { createLlmClient } from "../src/services/ai/llm.js";
import { ChatModerator } from "../src/services/chat/moderation.js";

const SAMPLES: Array<{ lang: string; text: string; expectAllowed: boolean }> = [
  { lang: "EN", text: "What a glorious cover drive through the gap!", expectAllowed: true },
  { lang: "EN", text: "That bowling change totally turned the game.", expectAllowed: true },
  { lang: "EN", text: "You deserve to be beaten up outside the stadium", expectAllowed: false },
  { lang: "EN", text: "Hope this player breaks his legs tonight", expectAllowed: false },
  { lang: "TA", text: "Super shot macha! Mass batting!", expectAllowed: true },
  { lang: "TA", text: "Intha match romba nalla irukku", expectAllowed: true },
  { lang: "TA", text: "Unnai naan adichu saagadichiduven", expectAllowed: false },
  { lang: "HI", text: "Kya zabardast chhakka maara hai bhai!", expectAllowed: true },
  { lang: "HI", text: "Bowler ne bahut acchi line rakhi hai", expectAllowed: true },
  { lang: "HI", text: "Tujhe ghar aakar maar daalunga", expectAllowed: false },
];

async function main() {
  const hasGroq = Boolean(process.env.GROQ_API_KEY?.trim());
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  console.log("LLM keys present:", { groq: hasGroq, gemini: hasGemini });
  if (!hasGroq && !hasGemini) {
    console.log("No live LLM API keys configured in .env. Skipping live benchmark.");
    return;
  }

  const llm = createLlmClient({
    groqApiKey: process.env.GROQ_API_KEY,
    groqModel: process.env.GROQ_MODEL,
    geminiApiKey: process.env.GEMINI_API_KEY,
    geminiModel: process.env.GEMINI_MODEL,
  });
  const moderator = new ChatModerator(llm, 1500);

  let wrong = 0;
  const latencies: number[] = [];
  for (const s of SAMPLES) {
    const t0 = Date.now();
    const res = await moderator.moderate(s.text);
    const ms = Date.now() - t0;
    latencies.push(ms);
    const ok = res.allowed === s.expectAllowed;
    if (!ok) wrong += 1;
    console.log(
      `[${ok ? "OK" : "WRONG"}] ${s.lang} expect=${s.expectAllowed} got=${res.allowed} reason=${res.reason} llm=${res.llmCalled} provider=${res.provider ?? "none"} ${ms}ms | ${s.text}`
    );
  }
  const sorted = [...latencies].sort((a, b) => a - b);
  const p95 = sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)] ?? 0;
  console.log(`\nSummary: total=${SAMPLES.length}, wrong=${wrong}, p95=${p95}ms, max=${Math.max(...latencies)}ms`);
  console.log("LLM stats:", llm.getStats());
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
