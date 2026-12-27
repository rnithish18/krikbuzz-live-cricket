import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { ChevronDown, ChevronUp, Play, Sparkles } from "lucide-react";
import {
  BALLS_PER_OVER,
  ballTotalRuns,
  isBallLegal,
  type BallRecord,
} from "@krikbuzz/shared";
import { getBallBadge } from "./ballFormat";

type BallFilter = "all" | "boundaries" | "wickets" | "extras" | "ai";

interface BallTimelineProps {
  balls: readonly BallRecord[];
  activeCycle: number;
  activeInnings: number;
  highlightSeq: number | null;
  onSelectBall: (ball: BallRecord) => void;
  onReplayOver: (overNum: number, overBalls: BallRecord[]) => void;
}

function matchesFilter(ball: BallRecord, filter: BallFilter): boolean {
  if (filter === "all") return true;
  if (filter === "boundaries") {
    return !ball.isWicket && (ball.batterRuns === 4 || ball.batterRuns === 6);
  }
  if (filter === "wickets") return ball.isWicket;
  if (filter === "extras") return ball.extraType !== "NONE";
  if (filter === "ai") return ball.commentarySource === "LLM";
  return true;
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return "";
  }
}

export function BallTimeline({
  balls,
  activeCycle,
  activeInnings,
  highlightSeq,
  onSelectBall,
  onReplayOver,
}: BallTimelineProps) {
  const [filter, setFilter] = useState<BallFilter>("all");
  const [overLimit, setOverLimit] = useState<number>(10);
  const [toggledOvers, setToggledOvers] = useState<Map<number, boolean>>(
    () => new Map()
  );

  const innBalls = useMemo(
    () =>
      balls.filter(
        (b) => b.cycle === activeCycle && b.innings === activeInnings
      ),
    [balls, activeCycle, activeInnings]
  );

  const filterCounts = useMemo(() => {
    let boundaries = 0;
    let wickets = 0;
    let extras = 0;
    let ai = 0;
    for (const b of innBalls) {
      if (!b.isWicket && (b.batterRuns === 4 || b.batterRuns === 6)) boundaries += 1;
      if (b.isWicket) wickets += 1;
      if (b.extraType !== "NONE") extras += 1;
      if (b.commentarySource === "LLM") ai += 1;
    }
    return { all: innBalls.length, boundaries, wickets, extras, ai };
  }, [innBalls]);

  const byOver = useMemo(() => {
    const map = new Map<number, BallRecord[]>();
    for (const b of innBalls) {
      const arr = map.get(b.over);
      if (arr) arr.push(b);
      else map.set(b.over, [b]);
    }
    return map;
  }, [innBalls]);

  const overNums = useMemo(
    () => [...byOver.keys()].sort((a, b) => b - a),
    [byOver]
  );

  if (innBalls.length === 0) {
    return (
      <div className="border border-[#2A323B] bg-[#171C22] p-6 text-center text-sm text-[#929BA7]">
        Waiting for the first delivery of innings {activeInnings}.
      </div>
    );
  }

  const toggleOver = (overNum: number, currentlyExpanded: boolean) => {
    setToggledOvers((prev) => {
      const next = new Map(prev);
      next.set(overNum, !currentlyExpanded);
      return next;
    });
  };

  const matchingOvers = overNums
    .map((overNum, idx) => {
      const overBallsAsc = [...(byOver.get(overNum) ?? [])].sort(
        (a, b) => a.seq - b.seq
      );
      const filteredDesc = [...overBallsAsc]
        .reverse()
        .filter((b) => matchesFilter(b, filter));
      return { overNum, idx, overBallsAsc, filteredDesc };
    })
    .filter((entry) => entry.filteredDesc.length > 0);
  const renderedOvers =
    filter === "all" && highlightSeq === null
      ? matchingOvers.slice(0, overLimit)
      : matchingOvers;
  const hiddenOverCount = Math.max(0, matchingOvers.length - renderedOvers.length);

  return (
    <div className="space-y-2.5" role="feed" aria-label="Ball by ball commentary feed">
      {/* BallVision Filter Bar */}
      <div
        className="flex flex-wrap items-center gap-1.5 border border-[#2A323B] bg-[#11151A] px-2.5 py-2"
        role="group"
        aria-label="Filter deliveries"
      >
        {(
          [
            { id: "all", label: `All (${filterCounts.all})` },
            { id: "boundaries", label: `4s/6s (${filterCounts.boundaries})` },
            { id: "wickets", label: `W (${filterCounts.wickets})` },
            { id: "extras", label: `Extras (${filterCounts.extras})` },
            { id: "ai", label: `AI (${filterCounts.ai})` },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setFilter(item.id)}
            aria-pressed={filter === item.id}
            className={`border px-2 py-0.5 text-[10px] font-bold tracking-wider tabular-nums uppercase transition-colors ${
              filter === item.id
                ? item.id === "wickets"
                  ? "border-[#FF7438] bg-[#FF7438]/15 text-[#FF7438]"
                  : "border-[#C5F45B] bg-[#C5F45B]/15 text-[#C5F45B]"
                : "border-[#2A323B] bg-[#171C22] text-[#929BA7] hover:text-[#F5F7FA]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {renderedOvers.length === 0 ? (
        <div className="border border-[#2A323B] bg-[#171C22] p-5 text-center text-xs text-[#929BA7]">
          No deliveries match this filter yet in innings {activeInnings}.
        </div>
      ) : (
        renderedOvers.map(({ overNum, idx, overBallsAsc, filteredDesc }) => {
          const overRuns = overBallsAsc.reduce(
            (s, b) => s + ballTotalRuns(b),
            0
          );
          const overWkts = overBallsAsc.filter((b) => b.isWicket).length;
          const overExtras = overBallsAsc.filter((b) => b.extraType !== "NONE").length;
          const legalCount = overBallsAsc.filter((b) =>
            isBallLegal(b.extraType)
          ).length;
          const isComplete = legalCount >= BALLS_PER_OVER;
          const hasHighlight =
            highlightSeq !== null &&
            overBallsAsc.some((b) => b.seq === highlightSeq);

          // Latest 3 overs open by default; filtered views or highlighted seq expand automatically.
          const defaultExpanded = idx < 3 || filter !== "all" || hasHighlight;
          const expanded = toggledOvers.has(overNum)
            ? toggledOvers.get(overNum)!
            : defaultExpanded;

          return (
            <div
              key={overNum}
              style={{ contentVisibility: "auto", containIntrinsicSize: "0 44px" }}
              className="border border-[#2A323B] bg-[#171C22]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2A323B] bg-[#11151A] px-3 py-2">
                <button
                  type="button"
                  onClick={() => toggleOver(overNum, expanded)}
                  aria-expanded={expanded}
                  className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left"
                >
                  <span className="inline-flex items-center gap-1 font-display text-base font-bold tracking-wide text-[#F5F7FA] uppercase">
                    {expanded ? (
                      <ChevronUp className="h-3.5 w-3.5 text-[#929BA7]" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-[#929BA7]" aria-hidden="true" />
                    )}
                    Over {overNum}
                  </span>
                  <span className="text-[11px] tabular-nums text-[#929BA7]">
                    {overRuns}r · {overWkts}w
                    {overExtras > 0 ? ` · ${overExtras}ex` : ""}
                  </span>
                  {/* Compact over summary mini-strip */}
                  <span className="hidden items-center gap-1 sm:inline-flex">
                    {overBallsAsc.slice(-8).map((mb) => {
                      const mbBadge = getBallBadge(mb);
                      return (
                        <span
                          key={mb.seq}
                          className={`inline-flex h-4 min-w-[1.1rem] items-center justify-center border px-0.5 font-display text-[10px] leading-none tabular-nums ${mbBadge.cls}`}
                        >
                          {mbBadge.code}
                        </span>
                      );
                    })}
                  </span>
                </button>

                {isComplete && (
                  <button
                    type="button"
                    onClick={() => onReplayOver(overNum, overBallsAsc)}
                    className="inline-flex shrink-0 items-center gap-1 border border-[#2A323B] bg-[#171C22] px-2 py-0.5 text-[10px] font-semibold tracking-wider text-[#C5F45B] uppercase transition-colors hover:border-[#C5F45B]"
                  >
                    <Play className="h-3 w-3" aria-hidden="true" />
                    Replay
                  </button>
                )}
              </div>

              {expanded && (
                <div className="divide-y divide-[#2A323B]">
                  {filteredDesc.map((ball, rowIdx) => {
                    const badge = getBallBadge(ball);
                    const isHl = highlightSeq === ball.seq;
                    const isAi = ball.commentarySource === "LLM";
                    const ts = formatTime(ball.timestamp);
                    const isNewest = idx === 0 && rowIdx === 0;
                    return (
                      <motion.button
                        key={ball.seq}
                        id={`ball-seq-${ball.seq}`}
                        type="button"
                        initial={isNewest ? { opacity: 0, y: -5 } : false}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.16 }}
                        onClick={() => onSelectBall(ball)}
                        className={`flex w-full items-start gap-3 px-3 py-2.5 text-left transition-colors hover:bg-[#11151A] ${
                          isHl
                            ? "bg-[#C5F45B]/10 ring-1 ring-inset ring-[#C5F45B]"
                            : ""
                        }`}
                      >
                        <div className="flex w-11 shrink-0 flex-col items-center gap-1 pt-0.5">
                          <span
                            className={`inline-flex h-7 w-full items-center justify-center border font-display text-sm leading-none tabular-nums ${badge.cls}`}
                          >
                            {badge.code}
                          </span>
                          <span className="text-[10px] tabular-nums text-[#929BA7]">
                            {ball.over}.{ball.ballNumber}
                          </span>
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#929BA7]">
                            <span className="truncate font-semibold text-[#F5F7FA]">
                              {ball.bowler} to {ball.batter}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {isAi && (
                                <motion.span
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 1 }}
                                  transition={{ duration: 0.25 }}
                                  className="inline-flex items-center gap-0.5 border border-[#C5F45B]/50 bg-[#C5F45B]/10 px-1 text-[9px] font-bold tracking-wider text-[#C5F45B] uppercase"
                                >
                                  <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                                  AI
                                </motion.span>
                              )}
                              {ts && (
                                <span className="hidden tabular-nums text-[10px] text-[#65707D] sm:inline">
                                  {ts}
                                </span>
                              )}
                              <span className="tabular-nums text-[10px] text-[#929BA7]">
                                #{ball.seq}
                              </span>
                            </div>
                          </div>
                          <p className="mt-0.5 text-xs leading-relaxed text-[#F5F7FA]/90">
                            {ball.commentary ??
                              `${ball.batter} faces ${ball.bowler} (${badge.label}).`}
                          </p>
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })
      )}
      {hiddenOverCount > 0 && (
        <button
          type="button"
          onClick={() => setOverLimit((n) => n + 10)}
          className="w-full border border-[#2A323B] bg-[#11151A] py-2 text-[11px] font-bold tracking-wider text-[#C5F45B] uppercase transition-colors hover:border-[#C5F45B]"
        >
          Show older overs ({hiddenOverCount} more)
        </button>
      )}
    </div>
  );
}
