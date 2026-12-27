import { useEffect, useMemo, useState } from "react";
import { Users, X, ArrowUpRight } from "lucide-react";
import {
  TEAM_A_PLAYERS,
  TEAM_B_PLAYERS,
  computePlayerFaceOff,
  type BallRecord,
  type MatchScorecard,
  type MatchSummary,
} from "@krikbuzz/shared";
import { FanAvatar, SectionHeader, TeamLogo } from "./DesignPrimitives";
import { getBallBadge } from "./ballFormat";

export function SquadExplorer({
  match,
  balls,
  scorecard,
  onSelectPlayer,
  compact = false,
}: {
  match: MatchSummary;
  balls: BallRecord[];
  scorecard: MatchScorecard;
  onSelectPlayer: (name: string) => void;
  compact?: boolean;
}) {
  const [team, setTeam] = useState<"A" | "B">("A");
  const roster = team === "A" ? TEAM_A_PLAYERS : TEAM_B_PLAYERS;
  const teamLabel = team === "A" ? match.teamA : match.teamB;

  const statsMap = useMemo(() => {
    const m = new Map<string, ReturnType<typeof computePlayerFaceOff>>();
    for (const p of [...TEAM_A_PLAYERS, ...TEAM_B_PLAYERS]) {
      m.set(p, computePlayerFaceOff(balls, scorecard, p));
    }
    return m;
  }, [balls, scorecard]);

  return (
    <div className="space-y-3">
      <SectionHeader
        eyebrow="Fictional Simulated Squads · Current Cycle Stats"
        title="Squad Explorer"
        right={
          <div className="flex gap-1" role="tablist" aria-label="Select squad">
            <button
              type="button"
              role="tab"
              aria-selected={team === "A"}
              onClick={() => setTeam("A")}
              className={`inline-flex items-center gap-1.5 border px-2.5 py-1 text-[11px] font-bold uppercase ${
                team === "A"
                  ? "border-[#C5F45B] bg-[#C5F45B]/15 text-[#C5F45B]"
                  : "border-[#2A323B] bg-[#171C22] text-[#929BA7]"
              }`}
            >
              <TeamLogo short={match.teamAShort} accent="lime" size="sm" />
              {match.teamAShort}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={team === "B"}
              onClick={() => setTeam("B")}
              className={`inline-flex items-center gap-1.5 border px-2.5 py-1 text-[11px] font-bold uppercase ${
                team === "B"
                  ? "border-[#FF7438] bg-[#FF7438]/15 text-[#FF7438]"
                  : "border-[#2A323B] bg-[#171C22] text-[#929BA7]"
              }`}
            >
              <TeamLogo short={match.teamBShort} accent="orange" size="sm" />
              {match.teamBShort}
            </button>
          </div>
        }
      />

      <p className="text-[11px] text-[#929BA7]">
        Showing <strong className="text-[#F5F7FA]">{teamLabel}</strong> ({roster.length} players). Tap any player for their live match breakdown.
      </p>

      <div
        className={`grid grid-cols-1 gap-2 sm:grid-cols-2 ${
          compact ? "" : "lg:grid-cols-3"
        }`}
      >
        {roster.map((name, idx) => {
          const st = statsMap.get(name);
          const bat = st?.batting;
          const bowl = st?.bowling;
          const role = idx < 5 ? "Batter" : idx === 5 ? "All-rounder" : "Bowler";
          return (
            <button
              key={name}
              type="button"
              onClick={() => onSelectPlayer(name)}
              className="flex min-w-0 flex-col gap-2 overflow-hidden border border-[#2A323B] bg-[#171C22] p-2.5 text-left transition-colors hover:border-[#C5F45B] hover:bg-[#202730]"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <FanAvatar
                  name={name}
                  avatarKey={team === "A" ? (idx >= 6 ? "pacer" : "striker") : (idx >= 6 ? "spinner" : "captain")}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-heading text-sm font-bold text-[#F5F7FA]">
                    {name}
                  </p>
                  <p className="text-[10px] tracking-wider text-[#65707D] uppercase">{role}</p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-[#2A323B]/70 pt-1.5 text-[11px] tabular-nums">
                <span className="whitespace-nowrap">
                  <span className="mr-1 text-[9px] font-semibold tracking-wider text-[#65707D] uppercase">
                    Bat
                  </span>
                  {bat ? (
                    <strong className="font-bold text-[#C5F45B]">
                      {bat.runs} ({bat.balls})
                    </strong>
                  ) : (
                    <span className="text-[#65707D]">—</span>
                  )}
                </span>
                <span className="whitespace-nowrap text-right">
                  <span className="mr-1 text-[9px] font-semibold tracking-wider text-[#65707D] uppercase">
                    Bowl
                  </span>
                  {bowl ? (
                    <strong className="font-bold text-[#FF7438]">
                      {bowl.wickets}-{bowl.runsConceded} ({bowl.oversDisplay})
                    </strong>
                  ) : (
                    <span className="text-[#65707D]">—</span>
                  )}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function PlayerProfileDialog({
  playerName,
  match,
  balls,
  scorecard,
  onClose,
  onOpenSeq,
}: {
  playerName: string | null;
  match: MatchSummary;
  balls: BallRecord[];
  scorecard: MatchScorecard;
  onClose: () => void;
  onOpenSeq: (seq: number) => void;
}) {
  useEffect(() => {
    if (!playerName) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playerName, onClose]);

  const stats = useMemo(
    () => (playerName ? computePlayerFaceOff(balls, scorecard, playerName) : null),
    [playerName, balls, scorecard]
  );

  const playerBalls = useMemo(() => {
    if (!playerName) return [];
    return balls
      .filter(
        (b) =>
          b.cycle === scorecard.cycle &&
          (b.batter === playerName || b.bowler === playerName)
      )
      .slice(-12)
      .reverse();
  }, [playerName, balls, scorecard.cycle]);

  if (!playerName || !stats) return null;
  const isTeamA = (TEAM_A_PLAYERS as readonly string[]).includes(playerName);
  const teamName = isTeamA ? match.teamA : match.teamB;
  const teamShort = isTeamA ? match.teamAShort : match.teamBShort;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3"
      role="dialog"
      aria-modal="true"
      aria-label={`Player match profile: ${playerName}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[88vh] w-full max-w-lg overflow-y-auto border border-[#2A323B] bg-[#11151A]">
        <div className="flex items-center justify-between border-b border-[#2A323B] bg-[#171C22] px-4 py-3">
          <div className="flex items-center gap-3">
            <FanAvatar
              name={playerName}
              avatarKey={isTeamA ? "striker" : "captain"}
              size="lg"
            />
            <div>
              <h2 className="font-heading text-lg font-bold text-[#F5F7FA]">
                {playerName}
              </h2>
              <div className="flex items-center gap-1.5 text-[11px] text-[#929BA7]">
                <TeamLogo short={teamShort} accent={isTeamA ? "lime" : "orange"} size="sm" />
                <span>{teamName} · Cycle {scorecard.cycle}</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close player profile"
            className="border border-[#2A323B] p-1.5 text-[#929BA7] hover:border-[#C5F45B] hover:text-[#F5F7FA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="border border-[#2A323B] bg-[#171C22] p-3">
              <p className="mb-2 text-[10px] font-bold tracking-wider text-[#C5F45B] uppercase">
                Batting (This Match)
              </p>
              {stats.batting ? (
                <dl className="grid grid-cols-2 gap-y-1.5 text-xs tabular-nums">
                  <dt className="text-[#929BA7]">Runs</dt>
                  <dd className="text-right font-bold text-[#F5F7FA]">{stats.batting.runs}</dd>
                  <dt className="text-[#929BA7]">Balls</dt>
                  <dd className="text-right text-[#F5F7FA]">{stats.batting.balls}</dd>
                  <dt className="text-[#929BA7]">4s / 6s</dt>
                  <dd className="text-right text-[#F5F7FA]">{stats.batting.fours} / {stats.batting.sixes}</dd>
                  <dt className="text-[#929BA7]">Strike Rate</dt>
                  <dd className="text-right text-[#C5F45B]">
                    {stats.batting.balls > 0 ? stats.batting.strikeRate.toFixed(1) : "—"}
                  </dd>
                </dl>
              ) : (
                <p className="text-xs text-[#65707D]">— Not batted yet</p>
              )}
            </div>

            <div className="border border-[#2A323B] bg-[#171C22] p-3">
              <p className="mb-2 text-[10px] font-bold tracking-wider text-[#FF7438] uppercase">
                Bowling (This Match)
              </p>
              {stats.bowling ? (
                <dl className="grid grid-cols-2 gap-y-1.5 text-xs tabular-nums">
                  <dt className="text-[#929BA7]">Figures</dt>
                  <dd className="text-right font-bold text-[#F5F7FA]">
                    {stats.bowling.wickets}-{stats.bowling.runsConceded}
                  </dd>
                  <dt className="text-[#929BA7]">Overs / M</dt>
                  <dd className="text-right text-[#F5F7FA]">
                    {stats.bowling.oversDisplay} / {stats.bowling.maidens}
                  </dd>
                  <dt className="text-[#929BA7]">Economy</dt>
                  <dd className="text-right text-[#FF7438]">
                    {stats.bowling.legalBalls > 0 ? stats.bowling.economy.toFixed(2) : "—"}
                  </dd>
                  <dt className="text-[#929BA7]">Dot Ball %</dt>
                  <dd className="text-right text-[#F5F7FA]">{stats.bowling.dotBallPct}%</dd>
                </dl>
              ) : (
                <p className="text-xs text-[#65707D]">— Not bowled yet</p>
              )}
            </div>
          </div>

          <div>
            <p className="mb-2 flex items-center gap-1.5 text-[10px] font-bold tracking-wider text-[#929BA7] uppercase">
              <Users className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
              Recent Deliveries Involving {playerName}
            </p>
            {playerBalls.length === 0 ? (
              <p className="border border-[#2A323B] bg-[#171C22] p-3 text-xs text-[#65707D]">
                No deliveries recorded yet in Cycle {scorecard.cycle}.
              </p>
            ) : (
              <div className="divide-y divide-[#2A323B] border border-[#2A323B] bg-[#171C22]">
                {playerBalls.map((b) => {
                  const badge = getBallBadge(b);
                  return (
                    <button
                      key={b.seq}
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSeq(b.seq);
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-[#202730]"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`inline-flex h-6 w-8 shrink-0 items-center justify-center border font-display text-sm tabular-nums ${badge.cls}`}
                        >
                          {badge.code}
                        </span>
                        <span className="truncate text-[#F5F7FA]">
                          {b.over}.{b.ballNumber} · {b.commentary ?? `${b.batter} vs ${b.bowler}`}
                        </span>
                      </div>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#C5F45B]" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <p className="text-[10px] text-[#65707D]">
            Simulated match data only. No career or historical averages are fabricated.
          </p>
        </div>
      </div>
    </div>
  );
}
