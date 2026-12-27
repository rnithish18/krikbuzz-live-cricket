import { CircleDot } from "lucide-react";
import {
  OVER_START,
  type BallRecord,
  type MatchScorecard,
  type MatchSummary,
} from "@krikbuzz/shared";
import { getBallBadge } from "./ballFormat";

/**
 * Slim fixed desktop broadcast strip:
 * 2 batters | team score + run rate | bowler + this over's delivery circles.
 */
export function BottomBroadcastStrip({
  match,
  scorecard,
  onOpenBall,
  onSelectPlayer,
}: {
  match: MatchSummary;
  scorecard: MatchScorecard;
  onOpenBall: (ball: BallRecord) => void;
  onSelectPlayer: (name: string) => void;
}) {
  const inn = scorecard.current;
  if (!inn) return null;

  const striker = inn.batters.find((b) => b.name === inn.currentBatter);
  const nonStriker = inn.batters.find((b) => b.name === inn.currentNonStriker);
  const bowler = inn.bowlers.find((bw) => bw.name === inn.currentBowler);
  const currentOverNum =
    inn.ballsInOver === 0 && inn.legalBalls > 0
      ? inn.completedOvers
      : inn.completedOvers + OVER_START;
  const overBalls = inn.overs.find((o) => o.over === currentOverNum)?.balls ?? [];
  const battingShort =
    match.battingTeam === match.teamA ? match.teamAShort : match.teamBShort;

  return (
    <aside
      aria-label="Live broadcast strip"
      className="fixed inset-x-0 bottom-0 z-20 hidden h-12 border-t border-[#2A323B] bg-[#090B0E]/95 lg:block lg:pl-16"
    >
      <div className="mx-auto grid h-full max-w-[1440px] grid-cols-12 items-center gap-3 px-5 text-xs tabular-nums">
        {/* Two Batters */}
        <div className="col-span-4 flex min-w-0 items-center gap-4">
          {striker ? (
            <button
              type="button"
              onClick={() => onSelectPlayer(striker.name)}
              className="flex min-w-0 items-center gap-1.5 font-semibold text-[#F5F7FA] hover:text-[#C5F45B]"
            >
              <CircleDot className="h-3 w-3 shrink-0 text-[#C5F45B]" aria-hidden="true" />
              <span className="truncate">{striker.name}</span>
              <span className="text-[#C5F45B]">
                {striker.runs}({striker.balls})
              </span>
            </button>
          ) : (
            <span className="text-[#65707D]">—</span>
          )}
          {nonStriker && (
            <button
              type="button"
              onClick={() => onSelectPlayer(nonStriker.name)}
              className="flex min-w-0 items-center gap-1.5 text-[#929BA7] hover:text-[#F5F7FA]"
            >
              <span className="truncate">{nonStriker.name}</span>
              <span>
                {nonStriker.runs}({nonStriker.balls})
              </span>
            </button>
          )}
        </div>

        {/* Center Team Score + CRR */}
        <div className="col-span-3 flex items-center justify-center gap-2.5 border-x border-[#2A323B] px-2">
          <span className="font-display text-sm font-bold text-[#C5F45B] uppercase">
            {battingShort}
          </span>
          <span className="font-display text-2xl leading-none font-extrabold text-[#F5F7FA]">
            {scorecard.totalRuns}/{scorecard.wickets}
          </span>
          <span className="text-[11px] text-[#929BA7]">
            ({scorecard.oversDisplay}) · {scorecard.runRate.toFixed(2)}
          </span>
        </div>

        {/* Bowler + Current Over Circles */}
        <div className="col-span-5 flex min-w-0 items-center justify-end gap-3">
          {bowler && (
            <button
              type="button"
              onClick={() => onSelectPlayer(bowler.name)}
              className="flex min-w-0 items-center gap-1.5 text-[#F5F7FA] hover:text-[#FF7438]"
            >
              <span className="truncate font-semibold">{bowler.name}</span>
              <span className="shrink-0 text-[#FF7438]">
                {bowler.wickets}-{bowler.runsConceded} ({bowler.oversDisplay})
              </span>
            </button>
          )}

          <div
            className="flex shrink-0 items-center gap-1"
            aria-label={`Over ${currentOverNum} deliveries`}
          >
            {overBalls.slice(-8).map((b) => {
              const badge = getBallBadge(b);
              return (
                <button
                  key={b.seq}
                  type="button"
                  onClick={() => onOpenBall(b)}
                  title={`${b.over}.${b.ballNumber}: ${badge.label}`}
                  className={`flex h-6 min-w-6 items-center justify-center rounded-full border px-1 font-display text-[11px] font-bold leading-none ${badge.cls}`}
                >
                  {badge.code}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </aside>
  );
}
