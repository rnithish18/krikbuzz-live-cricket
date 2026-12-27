import { useState } from "react";
import { ClipboardList, CircleDot, ArrowUpRight } from "lucide-react";
import type {
  BatterStats,
  MatchScorecard,
  MatchSummary,
} from "@krikbuzz/shared";
import { FanAvatar, TeamLogo } from "./DesignPrimitives";

function formatDismissal(b: BatterStats): string {
  if (!b.isOut) return "not out";
  const type = b.dismissalType ?? "BOWLED";
  const bowler = b.dismissalBowler;
  if (type === "RUN_OUT") return "run out";
  if (type === "BOWLED") return bowler ? `b ${bowler}` : "bowled";
  if (type === "CAUGHT") return bowler ? `c · b ${bowler}` : "caught";
  if (type === "LBW") return bowler ? `lbw b ${bowler}` : "lbw";
  if (type === "STUMPED") return bowler ? `st · b ${bowler}` : "stumped";
  if (type === "HIT_WICKET") return bowler ? `hit wkt b ${bowler}` : "hit wicket";
  return String(type).toLowerCase().replace("_", " ");
}

export function FullScorecard({
  match,
  scorecard,
  onSelectPlayer,
  onOpenSeq,
  layout = "stacked",
}: {
  match: MatchSummary;
  scorecard: MatchScorecard;
  onSelectPlayer: (name: string) => void;
  onOpenSeq: (seq: number) => void;
  layout?: "stacked" | "split";
}) {
  const [selectedInn, setSelectedInn] = useState<number | null>(null);
  const available = scorecard.innings.map((i) => i.innings);
  const activeInnNum =
    selectedInn !== null && available.includes(selectedInn)
      ? selectedInn
      : scorecard.currentInnings;
  const inn = scorecard.innings.find((i) => i.innings === activeInnNum) ?? null;

  const teamForInnings = (innNum: number) =>
    innNum === 1
      ? { name: match.teamA, short: match.teamAShort, accent: "lime" as const }
      : { name: match.teamB, short: match.teamBShort, accent: "orange" as const };
  const batTeam = teamForInnings(activeInnNum);
  const bowlTeam = teamForInnings(activeInnNum === 1 ? 2 : 1);

  return (
    <section
      aria-label="Full match scorecard"
      className="overflow-hidden rounded-xl border border-[#29333E] bg-[#151B22]"
    >
      {/* Header + Innings Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#29333E] bg-[#10141A] px-3 py-2">
        <span className="inline-flex items-center gap-1.5 font-heading text-xs font-bold tracking-wider text-[#F5F7FA] uppercase">
          <ClipboardList className="h-3.5 w-3.5 text-[#FF7438]" aria-hidden="true" />
          Full Scorecard
          <span className="ml-1 text-[10px] font-normal tabular-nums text-[#667382]">
            · Cycle {scorecard.cycle}
          </span>
        </span>

        <div className="flex gap-1" role="tablist" aria-label="Innings scorecard">
          {[1, 2].map((num) => {
            const card = scorecard.innings.find((i) => i.innings === num);
            const t = teamForInnings(num);
            const active = activeInnNum === num;
            return (
              <button
                key={num}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={!card}
                onClick={() => setSelectedInn(num)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition-colors ${
                  active
                    ? "border-[#FF7438] bg-[#FF7438]/15 text-[#F5F7FA]"
                    : "border-[#29333E] bg-[#151B22] text-[#929BA7] hover:text-[#F5F7FA]"
                } disabled:cursor-not-allowed disabled:opacity-40`}
              >
                <TeamLogo short={t.short} accent={t.accent} size="sm" />
                <span>{t.short}</span>
                <span className="font-display text-xs tabular-nums text-[#C5F45B]">
                  {card ? `${card.runs}/${card.wickets}` : "—"}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {!inn ? (
        <div className="p-6 text-center text-xs text-[#929BA7]">
          No deliveries recorded for this innings yet.
        </div>
      ) : (
        <>
          {/* Two-column broadcast split on desktop (stacked on mobile / compact rail) */}
          <div
            className={
              layout === "split"
                ? "grid grid-cols-1 divide-y divide-[#29333E] xl:grid-cols-12 xl:divide-x xl:divide-y-0"
                : "divide-y divide-[#29333E]"
            }
          >
            {/* Batting Table */}
            <div className={`overflow-x-auto ${layout === "split" ? "xl:col-span-6" : ""}`}>
              <div className="flex items-center justify-between border-b border-[#29333E]/80 bg-[#10141A]/60 px-3 py-1.5 text-[10px] font-bold tracking-wider uppercase">
                <span className="text-[#C5F45B]">{batTeam.short} — Batting</span>
                <span className="text-[#667382]">{inn.batters.length} batted</span>
              </div>
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="border-b border-[#29333E] text-[10px] font-semibold tracking-wider text-[#667382] uppercase">
                  <tr>
                    <th className="py-2 pr-2 pl-3">Batter</th>
                    <th className="px-1.5 py-2 text-right">R</th>
                    <th className="px-1.5 py-2 text-right">B</th>
                    <th className="px-1.5 py-2 text-right">4s</th>
                    <th className="px-1.5 py-2 text-right">6s</th>
                    <th className="py-2 pr-3 pl-1.5 text-right">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#29333E]/60">
                  {inn.batters.map((b) => {
                    const onStrike =
                      inn.innings === scorecard.currentInnings &&
                      b.name === inn.currentBatter &&
                      !b.isOut;
                    const atCrease =
                      inn.innings === scorecard.currentInnings &&
                      (b.name === inn.currentBatter || b.name === inn.currentNonStriker) &&
                      !b.isOut;
                    return (
                      <tr
                        key={b.name}
                        className={atCrease ? "bg-[#C5F45B]/[0.06]" : "hover:bg-[#1D252E]/50"}
                      >
                        <td className="py-1.5 pr-2 pl-3">
                          <button
                            type="button"
                            onClick={() => onSelectPlayer(b.name)}
                            className="flex min-w-0 items-center gap-2 text-left hover:text-[#C5F45B]"
                          >
                            <FanAvatar
                              name={b.name}
                              avatarKey={activeInnNum === 1 ? "striker" : "captain"}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <span className="flex items-center gap-1 font-semibold text-[#F5F7FA]">
                                <span className="truncate">{b.name}</span>
                                {onStrike && (
                                  <CircleDot
                                    className="h-3 w-3 shrink-0 text-[#C5F45B]"
                                    aria-label="on strike"
                                  />
                                )}
                              </span>
                              <span
                                className={`block truncate text-[10px] ${
                                  b.isOut ? "text-[#929BA7]" : "text-[#C5F45B]"
                                }`}
                              >
                                {formatDismissal(b)}
                              </span>
                            </div>
                          </button>
                        </td>
                        <td className="px-1.5 py-1.5 text-right font-bold text-[#F5F7FA]">
                          {b.runs}
                        </td>
                        <td className="px-1.5 py-1.5 text-right text-[#929BA7]">
                          {b.balls}
                        </td>
                        <td className="px-1.5 py-1.5 text-right text-[#929BA7]">
                          {b.fours}
                        </td>
                        <td className="px-1.5 py-1.5 text-right text-[#929BA7]">
                          {b.sixes}
                        </td>
                        <td className="py-1.5 pr-3 pl-1.5 text-right text-[#929BA7]">
                          {b.balls > 0 ? b.strikeRate.toFixed(1) : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Bowling Table */}
            <div className={`overflow-x-auto ${layout === "split" ? "xl:col-span-6" : ""}`}>
              <div className="flex items-center justify-between border-b border-[#29333E]/80 bg-[#10141A]/60 px-3 py-1.5 text-[10px] font-bold tracking-wider uppercase">
                <span className="text-[#FF7438]">{bowlTeam.short} — Bowling</span>
                <span className="text-[#667382]">{inn.bowlers.length} used</span>
              </div>
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="border-b border-[#29333E] text-[10px] font-semibold tracking-wider text-[#667382] uppercase">
                  <tr>
                    <th className="py-2 pr-2 pl-3">Bowler</th>
                    <th className="px-1.5 py-2 text-right">O</th>
                    <th className="px-1.5 py-2 text-right">M</th>
                    <th className="px-1.5 py-2 text-right">R</th>
                    <th className="px-1.5 py-2 text-right">W</th>
                    <th className="py-2 pr-3 pl-1.5 text-right">ECON</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#29333E]/60">
                  {inn.bowlers.map((bw) => {
                    const bowlingNow =
                      inn.innings === scorecard.currentInnings &&
                      bw.name === inn.currentBowler;
                    return (
                      <tr
                        key={bw.name}
                        className={bowlingNow ? "bg-[#FF7438]/10" : "hover:bg-[#1D252E]/50"}
                      >
                        <td className="py-1.5 pr-2 pl-3">
                          <button
                            type="button"
                            onClick={() => onSelectPlayer(bw.name)}
                            className="text-left hover:text-[#FF7438]"
                          >
                            <span className="block font-semibold text-[#F5F7FA]">
                              {bw.name}
                              {bowlingNow && (
                                <span className="ml-1.5 rounded-full bg-[#FF7438]/20 px-1.5 py-0.5 text-[8px] font-bold text-[#FF7438] uppercase">
                                  Live
                                </span>
                              )}
                            </span>
                            {(bw.wides > 0 || bw.noBalls > 0) && (
                              <span className="text-[10px] text-[#667382]">
                                wd {bw.wides} · nb {bw.noBalls}
                              </span>
                            )}
                          </button>
                        </td>
                        <td className="px-1.5 py-1.5 text-right text-[#929BA7]">
                          {bw.oversDisplay}
                        </td>
                        <td className="px-1.5 py-1.5 text-right text-[#929BA7]">
                          {bw.maidens}
                        </td>
                        <td className="px-1.5 py-1.5 text-right text-[#929BA7]">
                          {bw.runsConceded}
                        </td>
                        <td className="px-1.5 py-1.5 text-right font-bold text-[#FF7438]">
                          {bw.wickets}
                        </td>
                        <td className="py-1.5 pr-3 pl-1.5 text-right text-[#929BA7]">
                          {bw.legalBalls > 0 ? bw.economy.toFixed(2) : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Bottom Summary Bar: Extras | Total | CRR  +  Fall of Wickets pills */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#29333E] bg-[#10141A] px-3 py-2.5 text-xs tabular-nums">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-[#929BA7]">
                Extras: <strong className="text-[#F5F7FA]">{inn.extras.total}</strong>{" "}
                <span className="text-[10px] text-[#667382]">
                  (wd {inn.extras.wides}, nb {inn.extras.noBalls}, b {inn.extras.byes}, lb {inn.extras.legByes})
                </span>
              </span>
              <span className="text-[#29333E]">|</span>
              <span className="text-[#929BA7]">
                Total:{" "}
                <strong className="font-display text-base text-[#F5F7FA]">
                  {inn.runs}/{inn.wickets}
                </strong>
              </span>
              <span className="text-[#29333E]">|</span>
              <span className="text-[#929BA7]">
                CRR: <strong className="text-[#C5F45B]">{inn.runRate.toFixed(2)}</strong>
              </span>
            </div>

            {inn.fallOfWickets.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-bold tracking-wider text-[#667382] uppercase">
                  Fall of Wickets
                </span>
                {inn.fallOfWickets.map((fow) => (
                  <button
                    key={fow.seq}
                    type="button"
                    onClick={() => onOpenSeq(fow.seq)}
                    title={`${fow.batter} (${fow.oversDisplay}) — jump to #${fow.seq}`}
                    className="inline-flex items-center gap-0.5 rounded-full border border-[#29333E] bg-[#151B22] px-2.5 py-0.5 text-[10px] font-bold tabular-nums text-[#F5F7FA] transition-colors hover:border-[#FF7438] hover:text-[#FF7438]"
                  >
                    {fow.wicketNumber}-{fow.runs}
                    <ArrowUpRight className="h-2.5 w-2.5 text-[#667382]" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
