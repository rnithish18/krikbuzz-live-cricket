import { useState } from "react";
import { Sparkles, Share2, Check, ArrowUpRight } from "lucide-react";
import type { MatchMoment } from "@krikbuzz/shared";

export function MatchMomentsPanel({
  moments,
  onOpenSeq,
}: {
  moments: MatchMoment[];
  onOpenSeq: (seq: number) => void;
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleShare = async (m: MatchMoment) => {
    const txt = `KRIKBUZZ LIVE Moment: ${m.title} — ${m.detail} (seq #${m.seq})`;
    try {
      await navigator.clipboard.writeText(txt);
      setCopiedId(m.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === m.id ? null : prev)), 2000);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div className="border border-[#2A323B] bg-[#171C22]">
      <div className="flex items-center justify-between border-b border-[#2A323B] bg-[#11151A] px-3 py-2">
        <span className="inline-flex items-center gap-1.5 font-heading text-xs font-bold tracking-wider text-[#F5F7FA] uppercase">
          <Sparkles className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
          Match Moments
        </span>
        <span className="text-[10px] tabular-nums text-[#929BA7] uppercase">
          {moments.length} logged
        </span>
      </div>

      {moments.length === 0 ? (
        <p className="p-4 text-center text-xs text-[#929BA7]">
          Key wickets, boundaries, milestones, and big overs appear here automatically.
        </p>
      ) : (
        <div className="max-h-[340px] divide-y divide-[#2A323B] overflow-y-auto">
          {moments.slice(0, 24).map((m) => {
            const isOrange = m.kind === "WICKET";
            const isLime = m.kind === "SIX" || m.kind === "FIFTY" || m.kind === "CENTURY";
            return (
              <div key={m.id} className="flex items-start justify-between gap-2 p-2.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`border px-1.5 py-0.5 text-[9px] font-bold tracking-wider uppercase ${
                        isOrange
                          ? "border-[#FF7438] bg-[#FF7438]/15 text-[#FF7438]"
                          : isLime
                            ? "border-[#C5F45B]/70 bg-[#C5F45B]/10 text-[#C5F45B]"
                            : "border-[#2A323B] bg-[#202730] text-[#F5F7FA]"
                      }`}
                    >
                      {m.kind.replace("_", " ")}
                    </span>
                    <span className="truncate font-heading text-xs font-bold text-[#F5F7FA]">
                      {m.title}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#929BA7]">{m.detail}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onOpenSeq(m.seq)}
                    className="inline-flex items-center gap-0.5 border border-[#2A323B] bg-[#11151A] px-1.5 py-1 text-[10px] font-semibold tabular-nums text-[#C5F45B] hover:border-[#C5F45B]"
                  >
                    #{m.seq}
                    <ArrowUpRight className="h-2.5 w-2.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleShare(m)}
                    aria-label={`Copy moment ${m.title}`}
                    className="border border-[#2A323B] bg-[#11151A] p-1 text-[#929BA7] hover:border-[#C5F45B] hover:text-[#F5F7FA]"
                  >
                    {copiedId === m.id ? (
                      <Check className="h-3 w-3 text-[#C5F45B]" />
                    ) : (
                      <Share2 className="h-3 w-3" />
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
