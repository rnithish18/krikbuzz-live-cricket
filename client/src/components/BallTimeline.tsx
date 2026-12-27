import { Play, Sparkles } from "lucide-react";
import { BALLS_PER_OVER, isBallLegal, type BallRecord } from "@krikbuzz/shared";
import { getBallBadge } from "./ballFormat";

interface BallTimelineProps {
  balls: readonly BallRecord[];
  activeCycle: number;
  activeInnings: number;
  highlightSeq: number | null;
  onSelectBall: (ball: BallRecord) => void;
  onReplayOver: (overNum: number, overBalls: BallRecord[]) => void;
}

export function BallTimeline({
  balls,
  activeCycle,
  activeInnings,
  highlightSeq,
  onSelectBall,
  onReplayOver,
}: BallTimelineProps) {
  const innBalls = balls.filter(
    (b) => b.cycle === activeCycle && b.innings === activeInnings
  );

  if (innBalls.length === 0) {
    return (
      <div className="border border-[#272E37] bg-[#171C22] p-6 text-center text-sm text-[#929BA7]">
        Waiting for the first delivery of innings {activeInnings}.
      </div>
    );
  }

  // Group by over descending (latest over first).
  const byOver = new Map<number, BallRecord[]>();
  for (const b of innBalls) {
    const arr = byOver.get(b.over);
    if (arr) arr.push(b);
    else byOver.set(b.over, [b]);
  }
  const overNums = [...byOver.keys()].sort((a, b) => b - a);

  return (
    <div className="space-y-3" role="feed" aria-label="Ball by ball commentary feed">
      {overNums.map((overNum) => {
        const overBallsAsc = [...(byOver.get(overNum) ?? [])].sort(
          (a, b) => a.seq - b.seq
        );
        const overBallsDesc = [...overBallsAsc].reverse();
        const overRuns = overBallsAsc.reduce(
          (s, b) => s + b.batterRuns + b.extraRuns,
          0
        );
        const overWkts = overBallsAsc.filter((b) => b.isWicket).length;
        const legalCount = overBallsAsc.filter((b) =>
          isBallLegal(b.extraType)
        ).length;
        const isComplete = legalCount >= BALLS_PER_OVER;

        return (
          <div key={overNum} className="border border-[#272E37] bg-[#171C22]">
            <div className="flex items-center justify-between border-b border-[#272E37] bg-[#11151A] px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="font-display text-base font-bold tracking-wide text-[#F5F7FA] uppercase">
                  Over {overNum}
                </span>
                <span className="text-xs tabular-nums text-[#929BA7]">
                  {overRuns} run{overRuns === 1 ? "" : "s"} · {overWkts} wkt
                  {overWkts === 1 ? "" : "s"}
                </span>
              </div>
              {isComplete && (
                <button
                  type="button"
                  onClick={() => onReplayOver(overNum, overBallsAsc)}
                  className="inline-flex items-center gap-1 border border-[#272E37] bg-[#171C22] px-2 py-0.5 text-[10px] font-semibold tracking-wider text-[#C5F45B] uppercase transition-colors hover:border-[#C5F45B]"
                >
                  <Play className="h-3 w-3" aria-hidden="true" />
                  Replay
                </button>
              )}
            </div>

            <div className="divide-y divide-[#272E37]">
              {overBallsDesc.map((ball) => {
                const badge = getBallBadge(ball);
                const isHl = highlightSeq === ball.seq;
                const isAi = ball.commentarySource === "LLM";
                return (
                  <button
                    key={ball.seq}
                    id={`ball-seq-${ball.seq}`}
                    type="button"
                    onClick={() => onSelectBall(ball)}
                    className={`flex w-full items-start gap-3 px-3 py-2.5 text-left transition-colors hover:bg-[#11151A] ${
                      isHl ? "bg-[#C5F45B]/10 ring-1 ring-inset ring-[#C5F45B]" : ""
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
                            <span className="inline-flex items-center gap-0.5 border border-[#C5F45B]/50 bg-[#C5F45B]/10 px-1 py-0.2 text-[9px] font-bold tracking-wider text-[#C5F45B] uppercase">
                              <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                              AI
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
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
