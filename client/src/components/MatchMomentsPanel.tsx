import { useMemo, useState } from "react";
import { Sparkles, Share2, Check, ArrowUpRight, Copy } from "lucide-react";
import type { MatchMoment } from "@krikbuzz/shared";

type MomentFilter = "all" | "wickets" | "boundaries" | "milestones";

export function MatchMomentsPanel({
  moments,
  onOpenSeq,
}: {
  moments: MatchMoment[];
  onOpenSeq: (seq: number) => void;
}) {
  const [filter, setFilter] = useState<MomentFilter>("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [shareNote, setShareNote] = useState<{ id: string; text: string } | null>(
    null
  );

  const filtered = useMemo(() => {
    if (filter === "all") return moments;
    if (filter === "wickets") return moments.filter((m) => m.kind === "WICKET");
    if (filter === "boundaries") {
      return moments.filter((m) => m.kind === "SIX" || m.kind === "FOUR");
    }
    return moments.filter(
      (m) =>
        m.kind === "FIFTY" ||
        m.kind === "CENTURY" ||
        m.kind === "PARTNERSHIP" ||
        m.kind === "BIG_OVER"
    );
  }, [moments, filter]);

  const handleShare = async (m: MatchMoment) => {
    const txt = `KRIKBUZZ LIVE (SIMULATED) · ${m.title} — ${m.detail} (Inn ${m.innings}, Ov ${m.over}.${m.ballNumber}, #${m.seq})`;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({ title: m.title, text: txt });
        setCopiedId(m.id);
        setShareNote({ id: m.id, text: "Shared via device sheet" });
        window.setTimeout(() => {
          setCopiedId((prev) => (prev === m.id ? null : prev));
          setShareNote((prev) => (prev?.id === m.id ? null : prev));
        }, 2200);
        return;
      }
    } catch {
      // User cancelled or share unavailable — fall through to clipboard.
    }

    try {
      await navigator.clipboard.writeText(txt);
      setCopiedId(m.id);
      setShareNote({ id: m.id, text: "Copied share text" });
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === m.id ? null : prev));
        setShareNote((prev) => (prev?.id === m.id ? null : prev));
      }, 2200);
    } catch {
      setShareNote({ id: m.id, text: txt });
      window.setTimeout(
        () => setShareNote((prev) => (prev?.id === m.id ? null : prev)),
        4000
      );
    }
  };

  return (
    <div className="border border-[#2A323B] bg-[#171C22]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2A323B] bg-[#11151A] px-3 py-2">
        <span className="inline-flex items-center gap-1.5 font-heading text-xs font-bold tracking-wider text-[#F5F7FA] uppercase">
          <Sparkles className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
          Match Moments
        </span>
        <span className="text-[10px] tabular-nums text-[#929BA7] uppercase">
          {filtered.length} of {moments.length}
        </span>
      </div>

      {/* Category Filter Strip */}
      <div
        className="flex flex-wrap gap-1 border-b border-[#2A323B] bg-[#11151A]/60 px-2.5 py-1.5"
        role="group"
        aria-label="Filter match moments"
      >
        {(
          [
            { id: "all", label: "All" },
            { id: "wickets", label: "Wickets" },
            { id: "boundaries", label: "4s/6s" },
            { id: "milestones", label: "Milestones" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            aria-pressed={filter === tab.id}
            className={`border px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase transition-colors ${
              filter === tab.id
                ? tab.id === "wickets"
                  ? "border-[#FF7438] bg-[#FF7438]/15 text-[#FF7438]"
                  : "border-[#C5F45B] bg-[#C5F45B]/15 text-[#C5F45B]"
                : "border-[#2A323B] bg-[#171C22] text-[#929BA7] hover:text-[#F5F7FA]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <p className="p-4 text-center text-xs text-[#929BA7]">
          {moments.length === 0
            ? "Key wickets, boundaries, milestones, and big overs appear here automatically."
            : "No moments logged in this category yet."}
        </p>
      ) : (
        <div className="max-h-[340px] divide-y divide-[#2A323B] overflow-y-auto">
          {filtered.slice(0, 24).map((m) => {
            const isOrange = m.kind === "WICKET";
            const isLime =
              m.kind === "SIX" || m.kind === "FIFTY" || m.kind === "CENTURY";
            const borderAccent = isOrange
              ? "border-l-[#FF7438]"
              : isLime
                ? "border-l-[#C5F45B]"
                : "border-l-[#65707D]";
            return (
              <div
                key={m.id}
                className={`border-l-2 p-2.5 transition-colors hover:bg-[#202730]/40 ${borderAccent}`}
              >
                <div className="flex items-start justify-between gap-2">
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
                      aria-label={`Share moment ${m.title}`}
                      className="border border-[#2A323B] bg-[#11151A] p-1 text-[#929BA7] hover:border-[#C5F45B] hover:text-[#F5F7FA]"
                    >
                      {copiedId === m.id ? (
                        <Check className="h-3 w-3 text-[#C5F45B]" />
                      ) : typeof navigator !== "undefined" &&
                        typeof navigator.share === "function" ? (
                        <Share2 className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                  </div>
                </div>
                {shareNote?.id === m.id && (
                  <p
                    role="status"
                    className="mt-1.5 border border-[#C5F45B]/40 bg-[#11151A] px-2 py-1 text-[10px] text-[#C5F45B]"
                  >
                    {shareNote.text}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
