import { useState } from "react";
import { Sparkles, ArrowUpRight, AlertCircle, Send } from "lucide-react";
import { api, type AskApiResponse } from "../api/client";

interface AskEntry {
  id: number;
  question: string;
  response?: AskApiResponse;
  error?: string;
}

interface AskPanelProps {
  matchId: string;
  onOpenSeq: (seq: number) => void;
}

const SUGGESTED_QUESTIONS = [
  "Who is the top scorer?",
  "What is the score?",
  "Best bowler so far?",
  "Current run rate?",
  "Last over summary?",
  "Current partnership?",
  "How many boundaries?",
];

export function AskPanel({ matchId, onOpenSeq }: AskPanelProps) {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<AskEntry[]>([]);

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
    } catch (err) {
      setHistory((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                error:
                  err instanceof Error
                    ? err.message
                    : "Unable to query match data.",
              }
            : item
        )
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-[460px] flex-col border border-[#272E37] bg-[#171C22] lg:h-[520px]">
      <div className="flex items-center justify-between border-b border-[#272E37] bg-[#11151A] px-3 py-2">
        <span className="inline-flex items-center gap-1.5 font-display text-base font-bold tracking-wide text-[#F5F7FA] uppercase">
          <Sparkles className="h-4 w-4 text-[#C5F45B]" aria-hidden="true" />
          CricketIQ · Ask
        </span>
        <span className="text-[10px] font-semibold tracking-wider text-[#929BA7] uppercase">
          DB-Grounded
        </span>
      </div>

      {/* Suggested chips */}
      <div className="flex flex-wrap gap-1.5 border-b border-[#272E37] bg-[#11151A]/60 px-3 py-2">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => submitQuestion(q)}
            className="border border-[#272E37] bg-[#171C22] px-2 py-1 text-[10px] font-medium text-[#F5F7FA] transition-colors hover:border-[#C5F45B] hover:text-[#C5F45B] disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto px-3 py-2.5">
        {history.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-3 text-center text-xs text-[#929BA7]">
            <p>Ask about the current cycle score, batters, bowlers, run rate, overs, or boundaries.</p>
            <p className="mt-1 text-[11px]">
              Every answer includes verified ball sequence receipts.
            </p>
          </div>
        ) : (
          history.map((item) => {
            const isRefusal = item.response?.source === "refusal";
            return (
              <div key={item.id} className="space-y-1.5">
                <div className="ml-6 border border-[#272E37] bg-[#11151A] px-2.5 py-1.5 text-xs text-[#F5F7FA]">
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
                    <span className="text-[#929BA7]">Checking stored balls...</span>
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
                        <div className="mt-2 flex flex-wrap items-center gap-1">
                          <span className="text-[10px] font-semibold tracking-wider text-[#929BA7] uppercase">
                            Receipts:
                          </span>
                          {item.response.receipts.slice(0, 8).map((seq) => (
                            <button
                              key={seq}
                              type="button"
                              onClick={() => onOpenSeq(seq)}
                              className="inline-flex items-center gap-0.5 border border-[#C5F45B]/60 bg-[#C5F45B]/10 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#C5F45B] hover:bg-[#C5F45B] hover:text-[#090B0E]"
                            >
                              #{seq}
                              <ArrowUpRight className="h-2.5 w-2.5" aria-hidden="true" />
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitQuestion(question);
        }}
        className="flex items-center gap-2 border-t border-[#272E37] bg-[#11151A] p-2"
      >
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
          className="min-w-0 flex-1 border border-[#272E37] bg-[#090B0E] px-2.5 py-2 text-xs text-[#F5F7FA] placeholder:text-[#929BA7]"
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
  );
}
