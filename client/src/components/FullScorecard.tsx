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
}: {
  match: MatchSummary;
  scorecard: MatchScorecard;
  onSelectPlayer: (name: string) => void;
  onOpenSeq: (seq: number) => void;
}) {
  const [selectedInn, setSelectedInn] = useState<number | null>(null);
  const available = scorecard.innings.map((i) => i.innings);
  const activeInnNum =
    selectedInn !== null && available.includes(selectedInn)
      ? selectedInn
      : scorecard.currentInnings;
  const inn = scorecard.innings.find((i) => i.innings === activeInnNum) ?? null;

  const teamForInnings = (innNum: number) =>
    innNum === 1 ? { name: match.teamA, short: match.teamAShort, accent: "lime" as const } : { name: match.teamB, short: match.teamBShort, accent: "orange" as const };

  return (
    <section
      aria-label="Full match scorecard"
      className="border border-[#2A323B] bg-[#171C22]"
    >
      {/* Header + Innings Tabs */}
      <div className="border-b border-[#2A323B] bg-[#11151A]">
        <div className="flex items-center justify-between px-3 py-2">
          <span className="inline-flex items-center gap-1.5 font-heading text-xs font-bold tracking-wider text-[#F5F7FA] uppercase">
            <ClipboardList className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
            Full Scorecard
          </span>
          <span className="text-[10px] tabular-nums text-[#65707D] uppercase">
            Cycle {scorecard.cycle}
          </span>
        </div>

        <div className="grid grid-cols-2 border-t border-[#2A323B]" role="tablist" aria-label="Innings scorecard">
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
                className={`flex items-center justify-between gap-2 border-b-2 px-3 py-2 text-left text-xs transition-colors ${
                  active
                    ? "border-[#C5F45B] bg-[#171C22] text-[#F5F7FA]"
                    : "border-transparent text-[#929BA7] hover:bg-[#171C22]/50"
                } disabled:cursor-not-allowed disabled:opacity-45`}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <TeamLogo short={t.short} accent={t.accent} size="sm" />
                  <span className="truncate font-heading font-bold">{t.short}</span>
                </span>
                <span className="shrink-0 font-display text-sm font-bold tabular-nums">
                  {card ? `${card.runs}/${card.wickets}` : "—"}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {!inn ? (
        <div className="p-5 text-center text-xs text-[#929BA7]">
          No deliveries recorded for this innings yet.
        </div>
      ) : (
        <div className="divide-y divide-[#2A323B]">
          {/* Batting Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-[#2A323B] bg-[#11151A]/70 text-[10px] font-semibold tracking-wider text-[#65707D] uppercase">
                <tr>
                  <th className="py-2 pr-2 pl-3">Batter</th>
                  <th className="px-1.5 py-2 text-right">R</th>
                  <th className="px-1.5 py-2 text-right">B</th>
                  <th className="px-1.5 py-2 text-right">4s</th>
                  <th className="px-1.5 py-2 text-right">6s</th>
                  <th className="py-2 pr-3 pl-1.5 text-right">SR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2A323B]/70">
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
                      className={atCrease ? "bg-[#202730]/45" : "hover:bg-[#202730]/30"}
                    >
                      <td className="py-2 pr-2 pl-3">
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
                                <CircleDot className="h-3 w-3 shrink-0 text-[#C5F45B]" aria-label="on strike" />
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
                      <td className="px-1.5 py-2 text-right font-bold text-[#F5F7FA]">
                        {b.runs}
                      </td>
                      <td className="px-1.5 py-2 text-right text-[#929BA7]">
                        {b.balls}
                      </td>
                      <td className="px-1.5 py-2 text-right text-[#929BA7]">
                        {b.fours}
                      </td>
                      <td className="px-1.5 py-2 text-right text-[#929BA7]">
                        {b.sixes}
                      </td>
                      <td className="py-2 pr-3 pl-1.5 text-right text-[#929BA7]">
                        {b.balls > 0 ? b.strikeRate.toFixed(1) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Extras & Total Summary */}
          <div className="space-y-1.5 bg-[#11151A]/60 px-3 py-2.5 text-xs tabular-nums">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[#929BA7]">Extras</span>
              <span className="text-[#F5F7FA]">
                <strong>{inn.extras.total}</strong>{" "}
                <span className="text-[11px] text-[#929BA7]">
                  (wd {inn.extras.wides}, nb {inn.extras.noBalls}, b {inn.extras.byes}, lb {inn.extras.legByes})
                </span>
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#2A323B] pt-1.5">
              <span className="font-heading font-bold text-[#F5F7FA] uppercase">
                Total
              </span>
              <span className="font-display text-lg font-extrabold text-[#C5F45B]">
                {inn.runs}/{inn.wickets}{" "}
                <span className="font-sans text-[11px] font-medium text-[#929BA7]">
                  ({inn.oversDisplay} ov · CRR {inn.runRate.toFixed(2)})
                </span>
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-[#929BA7]">
              <span>Current partnership</span>
              <span className="font-semibold text-[#F5F7FA]">
                {inn.partnership.runs} runs ({inn.partnership.balls} balls)
              </span>
            </div>
          </div>

          {/* Bowling Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-[#2A323B] bg-[#11151A]/70 text-[10px] font-semibold tracking-wider text-[#65707D] uppercase">
                <tr>
                  <th className="py-2 pr-2 pl-3">Bowler</th>
                  <th className="px-1.5 py-2 text-right">O</th>
                  <th className="px-1.5 py-2 text-right">M</th>
                  <th className="px-1.5 py-2 text-right">R</th>
                  <th className="px-1.5 py-2 text-right">W</th>
                  <th className="py-2 pr-3 pl-1.5 text-right">ECON</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2A323B]/70">
                {inn.bowlers.map((bw) => {
                  const bowlingNow =
                    inn.innings === scorecard.currentInnings &&
                    bw.name === inn.currentBowler;
                  return (
                    <tr
                      key={bw.name}
                      className={bowlingNow ? "bg-[#FF7438]/10" : "hover:bg-[#202730]/30"}
                    >
                      <td className="py-2 pr-2 pl-3">
                        <button
                          type="button"
                          onClick={() => onSelectPlayer(bw.name)}
                          className="text-left hover:text-[#FF7438]"
                        >
                          <span className="block font-semibold text-[#F5F7FA]">
                            {bw.name}
                            {bowlingNow && (
                              <span className="ml-1 text-[9px] font-bold text-[#FF7438] uppercase">
                                LIVE
                              </span>
                            )}
                          </span>
                          {(bw.wides > 0 || bw.noBalls > 0) && (
                            <span className="text-[10px] text-[#65707D]">
                              wd {bw.wides} · nb {bw.noBalls}
                            </span>
                          )}
                        </button>
                      </td>
                      <td className="px-1.5 py-2 text-right text-[#929BA7]">
                        {bw.oversDisplay}
                      </td>
                      <td className="px-1.5 py-2 text-right text-[#929BA7]">
                        {bw.maidens}
                      </td>
                      <td className="px-1.5 py-2 text-right text-[#929BA7]">
                        {bw.runsConceded}
                      </td>
                      <td className="px-1.5 py-2 text-right font-bold text-[#FF7438]">
                        {bw.wickets}
                      </td>
                      <td className="py-2 pr-3 pl-1.5 text-right text-[#929BA7]">
                        {bw.legalBalls > 0 ? bw.economy.toFixed(2) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Fall of Wickets */}
          {inn.fallOfWickets.length > 0 && (
            <div className="px-3 py-2.5">
              <p className="mb-1.5 text-[10px] font-bold tracking-wider text-[#65707D] uppercase">
                Fall of Wickets
              </p>
              <div className="flex flex-wrap gap-1.5">
                {inn.fallOfWickets.map((fow) => (
                  <button
                    key={fow.seq}
                    type="button"
                    onClick={() => onOpenSeq(fow.seq)}
                    className="inline-flex items-center gap-1 border border-[#FF7438]/40 bg-[#11151A] px-2 py-0.5 text-[10px] tabular-nums text-[#F5F7FA] hover:border-[#FF7438]"
                    title={`${fow.batter} (${fow.dismissalType.toLowerCase().replace("_", " ")}) — jump to ball #${fow.seq}`}
                  >
                    <strong className="text-[#FF7438]">
                      {fow.runs}-{fow.wicketNumber}
                    </strong>
                    <span className="text-[#929BA7]">
                      {fow.batter.split(" ").slice(-1)[0]} ({fow.oversDisplay})
                    </span>
                    <ArrowUpRight className="h-2.5 w-2.5 text-[#65707D]" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
