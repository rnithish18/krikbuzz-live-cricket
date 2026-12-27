import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Sparkles,
  Mic,
  MicOff,
  Volume2,
  Sliders,
  BrainCircuit,
  ArrowUpRight,
  Send,
  AlertCircle,
  ChevronDown,
} from "lucide-react";
import type { WhatIfResult } from "@krikbuzz/shared";
import {
  api,
  type AskApiResponse,
  type StrategyApiResponse,
  type SummaryItem,
} from "../api/client";
import { BROADCAST_EASE, SNAPPY_SPRING } from "../motion/motionTokens";
import { RollingNumber, TypingDots } from "./MotionPrimitives";
import { SummaryCard } from "./SummaryCard";

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecLike;
    webkitSpeechRecognition?: new () => SpeechRecLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const SUGGESTED_QUESTIONS = [
  "Who is the top scorer?",
  "What is the score?",
  "Best bowler so far?",
  "Current run rate?",
  "Last over summary?",
  "Current partnership?",
  "How many boundaries?",
  "How many wickets have fallen?",
];

export function CricketIQStudio({
  matchId,
  summaries,
  onOpenSeq,
  compact = false,
}: {
  matchId: string;
  summaries: SummaryItem[];
  onOpenSeq: (seq: number) => void;
  compact?: boolean;
}) {
  const [tab, setTab] = useState<"ask" | "strategist" | "whatif">("ask");
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakAnswers, setSpeakAnswers] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [history, setHistory] = useState<
    Array<{ id: number; question: string; response?: AskApiResponse; error?: string }>
  >([]);

  const [strategy, setStrategy] = useState<StrategyApiResponse | null>(null);
  const [strategyBusy, setStrategyBusy] = useState(false);

  const [nextOvers, setNextOvers] = useState(2);
  const [addedRuns, setAddedRuns] = useState(20);
  const [addedWickets, setAddedWickets] = useState(1);
  const [whatIfResult, setWhatIfResult] = useState<WhatIfResult | null>(null);
  const [whatIfBusy, setWhatIfBusy] = useState(false);
  const [expandedReceipts, setExpandedReceipts] = useState<Set<number>>(new Set());

  const toggleReceiptMeta = (id: number) => {
    setExpandedReceipts((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const submitQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || loading) return;
    const id = Date.now();
    setLoading(true);
    setQuestion("");
    setHistory((prev) => [...prev, { id, question: trimmed }]);
    try {
      const res = await api.askMatch(matchId, trimmed);
      setHistory((prev) =>
        prev.map((item) => (item.id === id ? { ...item, response: res } : item))
      );
      if (speakAnswers && "speechSynthesis" in window) {
        const cleanText = res.answer.replace(/\s*\[seq[^\]]*\]\s*$/i, "");
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(cleanText));
      }
    } catch (err) {
      setHistory((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                error: err instanceof Error ? err.message : "Unable to query match data.",
              }
            : item
        )
      );
    } finally {
      setLoading(false);
    }
  };

  const handleVoice = () => {
    setVoiceNote(null);
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceNote("Voice input is not supported in this browser — type your question below.");
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = "en-IN";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      setListening(true);
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript ?? "";
        if (transcript.trim()) {
          setQuestion(transcript);
          void submitQuestion(transcript);
        }
      };
      rec.onerror = () => {
        setListening(false);
        setVoiceNote("Could not capture audio. Check microphone permissions or type below.");
      };
      rec.onend = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
      setVoiceNote("Microphone could not be started.");
    }
  };

  const runStrategy = async () => {
    setStrategyBusy(true);
    try {
      setStrategy(await api.askStrategy(matchId));
    } finally {
      setStrategyBusy(false);
    }
  };

  const runWhatIf = async () => {
    setWhatIfBusy(true);
    try {
      setWhatIfResult(await api.whatIf(matchId, { nextOvers, addedRuns, addedWickets }));
    } finally {
      setWhatIfBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="border border-[#2A323B] bg-[#171C22]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2A323B] bg-[#11151A] px-3 py-2">
          <span className="inline-flex items-center gap-1.5 font-heading text-sm font-bold tracking-wide text-[#F5F7FA] uppercase">
            <Sparkles className="h-4 w-4 text-[#C5F45B]" aria-hidden="true" />
            CricketIQ Studio
          </span>
          <div className="flex items-center gap-1">
            {(
              [
                { id: "ask", label: "Ask", icon: Sparkles },
                { id: "strategist", label: "Strategist", icon: BrainCircuit },
                { id: "whatif", label: "What-If", icon: Sliders },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`relative inline-flex items-center gap-1 border px-2 py-1 text-[10px] font-bold tracking-wider uppercase transition-colors ${
                  tab === id
                    ? "border-[#C5F45B] text-[#090B0E]"
                    : "border-[#2A323B] bg-[#171C22] text-[#929BA7] hover:text-[#F5F7FA]"
                }`}
              >
                {tab === id && (
                  <motion.span
                    layoutId={compact ? "ciq-tab-compact" : "ciq-tab-full"}
                    transition={SNAPPY_SPRING}
                    aria-hidden="true"
                    className="absolute inset-0 bg-[#C5F45B]"
                  />
                )}
                <Icon className="relative h-3 w-3" aria-hidden="true" />
                <span className="relative">{label}</span>
              </button>
            ))}
          </div>
        </div>

        {tab === "ask" && (
          <div className={compact ? "flex h-[420px] flex-col" : "flex h-[500px] flex-col"}>
            <div className="flex flex-wrap gap-1.5 border-b border-[#2A323B] bg-[#11151A]/60 px-3 py-2">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={loading}
                  onClick={() => void submitQuestion(q)}
                  className="border border-[#2A323B] bg-[#171C22] px-2 py-1 text-[10px] font-medium text-[#F5F7FA] hover:border-[#C5F45B] hover:text-[#C5F45B] disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto px-3 py-2.5">
              {history.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center px-3 text-center text-xs text-[#929BA7]">
                  <p>Ask by text or voice about scores, batters, bowlers, run rate, partnerships, or overs.</p>
                  <p className="mt-1 text-[11px] text-[#65707D]">
                    Gemini primary + Groq fallback classify intent; PostgreSQL computes every number with #seq receipts.
                  </p>
                </div>
              ) : (
                history.map((item) => {
                  const isRefusal = item.response?.source === "refusal";
                  return (
                    <motion.div
                      key={item.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2, ease: BROADCAST_EASE }}
                      className="space-y-1.5"
                    >
                      <div className="ml-6 border border-[#2A323B] bg-[#11151A] px-2.5 py-1.5 text-xs text-[#F5F7FA]">
                        {item.question}
                      </div>
                      <div
                        className={`mr-4 border px-2.5 py-2 text-xs ${
                          item.error || isRefusal
                            ? "border-[#FF7438]/60 bg-[#FF7438]/10 text-[#F5F7FA]"
                            : "border-[#C5F45B]/40 bg-[#090B0E] text-[#F5F7FA]"
                        }`}
                      >
                        {!item.response && !item.error && (
                          <span className="inline-flex items-center gap-2 text-[#929BA7]">
                            <TypingDots colorClass="bg-[#C5F45B]" />
                            Checking stored balls
                          </span>
                        )}
                        {item.error && (
                          <span className="inline-flex items-center gap-1.5 text-[#FF7438]">
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                            {item.error}
                          </span>
                        )}
                        {item.response && (
                          <>
                            <p className="leading-relaxed">
                              {item.response.receipts.length > 0
                                ? item.response.answer.replace(/\s*\[seq[^\]]*\]\s*$/i, "")
                                : item.response.answer}
                            </p>
                            {item.response.receipts.length > 0 && (
                              <div className="mt-2 space-y-1.5">
                                <div className="flex flex-wrap items-center gap-1">
                                  <span className="text-[10px] font-semibold tracking-wider text-[#929BA7] uppercase">
                                    Receipts:
                                  </span>
                                  {item.response.receipts.slice(0, 8).map((seq) => (
                                    <button
                                      key={seq}
                                      type="button"
                                      onClick={() => onOpenSeq(seq)}
                                      className="inline-flex items-center gap-0.5 border border-[#C5F45B]/60 bg-[#C5F45B]/10 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#C5F45B] transition-colors hover:bg-[#C5F45B] hover:text-[#090B0E]"
                                    >
                                      #{seq}
                                      <ArrowUpRight className="h-2.5 w-2.5" aria-hidden="true" />
                                    </button>
                                  ))}
                                  <button
                                    type="button"
                                    onClick={() => toggleReceiptMeta(item.id)}
                                    aria-expanded={expandedReceipts.has(item.id)}
                                    className="ml-auto inline-flex items-center gap-0.5 text-[10px] text-[#929BA7] hover:text-[#F5F7FA]"
                                  >
                                    Details
                                    <ChevronDown
                                      className={`h-3 w-3 transition-transform ${
                                        expandedReceipts.has(item.id) ? "rotate-180" : ""
                                      }`}
                                      aria-hidden="true"
                                    />
                                  </button>
                                </div>
                                <AnimatePresence>
                                  {expandedReceipts.has(item.id) && (
                                    <motion.p
                                      initial={{ opacity: 0, height: 0 }}
                                      animate={{ opacity: 1, height: "auto" }}
                                      exit={{ opacity: 0, height: 0 }}
                                      transition={{ duration: 0.16 }}
                                      className="overflow-hidden border-t border-[#2A323B] pt-1 text-[10px] tabular-nums text-[#929BA7]"
                                    >
                                      Verified from {item.response.receipts.length} stored ball
                                      {item.response.receipts.length === 1 ? "" : "s"} · source:{" "}
                                      {item.response.source}
                                    </motion.p>
                                  )}
                                </AnimatePresence>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </motion.div>
                  );
                })
              )}
            </div>

            {voiceNote && (
              <p className="border-t border-[#2A323B] bg-[#11151A] px-3 py-1.5 text-[11px] text-[#FF7438]">
                {voiceNote}
              </p>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitQuestion(question);
              }}
              className="flex items-center gap-1.5 border-t border-[#2A323B] bg-[#11151A] p-2"
            >
              <button
                type="button"
                onClick={handleVoice}
                aria-label={listening ? "Listening" : "Ask by voice"}
                className={`relative inline-flex h-8 w-8 shrink-0 items-center justify-center border transition-colors ${
                  listening
                    ? "border-[#FF7438] bg-[#FF7438] text-[#090B0E]"
                    : "border-[#2A323B] bg-[#171C22] text-[#929BA7] hover:border-[#C5F45B] hover:text-[#C5F45B]"
                }`}
              >
                {listening && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 animate-ping border border-[#FF7438] opacity-70"
                  />
                )}
                {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setSpeakAnswers((v) => !v)}
                aria-pressed={speakAnswers}
                aria-label="Toggle spoken answers"
                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center border ${
                  speakAnswers
                    ? "border-[#C5F45B] bg-[#C5F45B]/15 text-[#C5F45B]"
                    : "border-[#2A323B] bg-[#171C22] text-[#65707D] hover:text-[#F5F7FA]"
                }`}
              >
                <Volume2 className="h-3.5 w-3.5" />
              </button>
              <label htmlFor="ask-input" className="sr-only">
                Ask about the match
              </label>
              <input
                id="ask-input"
                type="text"
                maxLength={300}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask CricketIQ (no login needed)..."
                className="min-w-0 flex-1 border border-[#2A323B] bg-[#090B0E] px-2.5 py-1.5 text-xs text-[#F5F7FA] placeholder:text-[#65707D]"
              />
              <button
                type="submit"
                disabled={loading}
                aria-label="Submit question"
                className="inline-flex h-8 shrink-0 items-center gap-1 border border-[#C5F45B] bg-[#C5F45B] px-3 text-xs font-bold tracking-wider text-[#090B0E] uppercase disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Ask
              </button>
            </form>
          </div>
        )}

        {tab === "strategist" && (
          <div className="space-y-3 p-4">
            <p className="text-xs text-[#929BA7]">
              Separates verified database facts from tactical interpretation. AI cannot introduce unverified numbers.
            </p>
            <button
              type="button"
              disabled={strategyBusy}
              onClick={() => void runStrategy()}
              className="border border-[#C5F45B] bg-[#C5F45B] px-3.5 py-2 text-xs font-bold tracking-wider text-[#090B0E] uppercase disabled:opacity-50"
            >
              {strategyBusy ? "Analyzing match state..." : "Generate Tactical Read"}
            </button>
            {strategy && (
              <div className="space-y-3">
                <div className="border border-[#2A323B] bg-[#11151A] p-3">
                  <p className="mb-1.5 text-[10px] font-bold tracking-wider text-[#C5F45B] uppercase">
                    Verified Match Facts
                  </p>
                  <ul className="space-y-1 text-xs text-[#F5F7FA]">
                    {strategy.facts.map((f, i) => (
                      <li key={i}>· {f}</li>
                    ))}
                  </ul>
                </div>
                <div className="border border-[#2A323B] bg-[#090B0E] p-3">
                  <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold tracking-wider uppercase">
                    <span className="text-[#FF7438]">Tactical Interpretation</span>
                    <span className="text-[#65707D]">
                      Source: {strategy.source}
                      {strategy.provider ? ` (${strategy.provider})` : ""}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[#F5F7FA]">
                    {strategy.interpretation}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "whatif" && (
          <div className="space-y-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-[#929BA7]">
                Explore hypothetical scenarios. Read-only — never modifies real match data.
              </p>
              <span className="shrink-0 border border-[#FF7438]/60 bg-[#FF7438]/10 px-1.5 py-0.5 text-[9px] font-bold text-[#FF7438] uppercase">
                Hypothetical
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block border border-[#2A323B] bg-[#11151A] p-2.5 text-xs">
                <span className="flex justify-between text-[#929BA7]">
                  <span>Next Overs</span>
                  <strong className="tabular-nums text-[#F5F7FA]">{nextOvers}</strong>
                </span>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={nextOvers}
                  onChange={(e) => setNextOvers(Number(e.target.value))}
                  className="mt-2 w-full accent-[#C5F45B]"
                />
              </label>
              <label className="block border border-[#2A323B] bg-[#11151A] p-2.5 text-xs">
                <span className="flex justify-between text-[#929BA7]">
                  <span>Added Runs</span>
                  <strong className="tabular-nums text-[#C5F45B]">+{addedRuns}</strong>
                </span>
                <input
                  type="range"
                  min={0}
                  max={60}
                  step={1}
                  value={addedRuns}
                  onChange={(e) => setAddedRuns(Number(e.target.value))}
                  className="mt-2 w-full accent-[#C5F45B]"
                />
              </label>
              <label className="block border border-[#2A323B] bg-[#11151A] p-2.5 text-xs">
                <span className="flex justify-between text-[#929BA7]">
                  <span>Added Wickets</span>
                  <strong className="tabular-nums text-[#FF7438]">+{addedWickets}</strong>
                </span>
                <input
                  type="range"
                  min={0}
                  max={5}
                  step={1}
                  value={addedWickets}
                  onChange={(e) => setAddedWickets(Number(e.target.value))}
                  className="mt-2 w-full accent-[#FF7438]"
                />
              </label>
            </div>

            <button
              type="button"
              disabled={whatIfBusy}
              onClick={() => void runWhatIf()}
              className="border border-[#C5F45B] bg-[#C5F45B] px-3.5 py-2 text-xs font-bold tracking-wider text-[#090B0E] uppercase disabled:opacity-50"
            >
              {whatIfBusy ? "Computing..." : "Simulate Scenario"}
            </button>

            {whatIfResult && (
              <motion.div
                key={`${whatIfResult.projectedRuns}-${whatIfResult.projectedWickets}-${whatIfResult.winProbability.battingPct}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, ease: BROADCAST_EASE }}
                className="border border-[#2A323B] bg-[#11151A] p-3 text-xs"
              >
                <p className="font-semibold text-[#F5F7FA]">{whatIfResult.summary}</p>
                <div className="mt-2 grid grid-cols-3 gap-2 tabular-nums">
                  <div className="border border-[#2A323B] bg-[#090B0E] p-2">
                    <span className="text-[10px] text-[#65707D] uppercase">Proj Score</span>
                    <div className="font-display text-xl font-bold text-[#F5F7FA]">
                      <RollingNumber value={whatIfResult.projectedRuns} durationMs={380} />/
                      {whatIfResult.projectedWickets}
                    </div>
                  </div>
                  <div className="border border-[#2A323B] bg-[#090B0E] p-2">
                    <span className="text-[10px] text-[#65707D] uppercase">Proj CRR</span>
                    <div className="font-display text-xl font-bold text-[#C5F45B]">
                      <RollingNumber value={whatIfResult.projectedRunRate} decimals={2} durationMs={380} />
                    </div>
                  </div>
                  <div className="border border-[#2A323B] bg-[#090B0E] p-2">
                    <span className="text-[10px] text-[#65707D] uppercase">Win Est</span>
                    <div className="font-display text-xl font-bold text-[#F5F7FA]">
                      <RollingNumber value={whatIfResult.winProbability.battingPct} suffix="%" durationMs={380} />
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </div>
        )}
      </div>

      {!compact && <SummaryCard summaries={summaries} onOpenSeq={onOpenSeq} />}
    </div>
  );
}
