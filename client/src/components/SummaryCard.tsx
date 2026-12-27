import { FileText, ArrowUpRight, Sparkles } from "lucide-react";
import type { SummaryItem } from "../api/client";

interface SummaryCardProps {
  summaries: SummaryItem[];
  onOpenSeq: (seq: number) => void;
}

export function SummaryCard({ summaries, onOpenSeq }: SummaryCardProps) {
  const latest = summaries[0];
  if (!latest) return null;

  return (
    <div className="border border-[#272E37] bg-[#171C22] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-display text-base font-bold tracking-wide text-[#F5F7FA] uppercase">
          <FileText className="h-4 w-4 text-[#C5F45B]" aria-hidden="true" />
          Innings {latest.innings} Wrap · Cycle {latest.cycle}
        </span>
        {latest.source === "LLM" && (
          <span className="inline-flex items-center gap-0.5 border border-[#C5F45B]/50 px-1.5 py-0.5 text-[9px] font-bold text-[#C5F45B] uppercase">
            <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
            AI
          </span>
        )}
      </div>

      <div className="space-y-2">
        {latest.highlights.map((h) => (
          <div
            key={h.id}
            className="border border-[#272E37] bg-[#11151A] px-2.5 py-2 text-xs"
          >
            <div className="mb-0.5 flex items-center justify-between text-[10px] font-semibold tracking-wider text-[#C5F45B] uppercase">
              <span>{h.label}</span>
              <span className="text-[#929BA7]">{h.source}</span>
            </div>
            <p className="text-[#F5F7FA]">{h.text}</p>
            {h.receipts.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {h.receipts.slice(0, 4).map((seq) => (
                  <button
                    key={seq}
                    type="button"
                    onClick={() => onOpenSeq(seq)}
                    className="inline-flex items-center gap-0.5 border border-[#272E37] px-1 py-0.5 text-[10px] tabular-nums text-[#929BA7] hover:border-[#C5F45B] hover:text-[#C5F45B]"
                  >
                    #{seq}
                    <ArrowUpRight className="h-2.5 w-2.5" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
