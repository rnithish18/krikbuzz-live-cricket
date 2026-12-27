import { useMemo, useState } from "react";
import { ArrowLeftRight, Swords } from "lucide-react";
import {
  computePlayerFaceOff,
  type BallRecord,
  type MatchScorecard,
} from "@krikbuzz/shared";
import { FanAvatar } from "./DesignPrimitives";

interface ComparisonRow {
  label: string;
  aText: string;
  bText: string;
  aVal: number | null;
  bVal: number | null;
  lowerIsBetter?: boolean;
}

export function PlayerFaceOffPanel({
  balls,
  scorecard,
}: {
  balls: BallRecord[];
  scorecard: MatchScorecard;
}) {
  const playerNames = useMemo(() => {
    const set = new Set<string>();
    for (const inn of scorecard.innings) {
      for (const b of inn.batters) set.add(b.name);
      for (const bw of inn.bowlers) set.add(bw.name);
    }
    return [...set];
  }, [scorecard]);

  const [playerA, setPlayerA] = useState<string>(playerNames[0] ?? "");
  const [playerB, setPlayerB] = useState<string>(
    playerNames[1] ?? playerNames[0] ?? ""
  );

  const resolvedA = playerNames.includes(playerA)
    ? playerA
    : (playerNames[0] ?? "");
  const resolvedB = playerNames.includes(playerB)
    ? playerB
    : (playerNames[1] ?? playerNames[0] ?? "");

  const statsA = useMemo(
    () => (resolvedA ? computePlayerFaceOff(balls, scorecard, resolvedA) : null),
    [balls, scorecard, resolvedA]
  );
  const statsB = useMemo(
    () => (resolvedB ? computePlayerFaceOff(balls, scorecard, resolvedB) : null),
    [balls, scorecard, resolvedB]
  );

  if (playerNames.length < 2 || !statsA || !statsB) {
    return (
      <div className="border border-[#2A323B] bg-[#171C22] p-4 text-center text-xs text-[#929BA7]">
        Player Face-Off activates once at least two players have recorded deliveries in this cycle.
      </div>
    );
  }

  const creaseBatter = scorecard.current?.currentBatter ?? null;
  const creaseBowler = scorecard.current?.currentBowler ?? null;

  const rows: ComparisonRow[] = [
    {
      label: "Runs",
      aText: statsA.batting ? String(statsA.batting.runs) : "—",
      bText: statsB.batting ? String(statsB.batting.runs) : "—",
      aVal: statsA.batting ? statsA.batting.runs : null,
      bVal: statsB.batting ? statsB.batting.runs : null,
    },
    {
      label: "Balls",
      aText: statsA.batting ? String(statsA.batting.balls) : "—",
      bText: statsB.batting ? String(statsB.batting.balls) : "—",
      aVal: statsA.batting ? statsA.batting.balls : null,
      bVal: statsB.batting ? statsB.batting.balls : null,
    },
    {
      label: "Strike Rate",
      aText: statsA.batting ? statsA.batting.strikeRate.toFixed(1) : "—",
      bText: statsB.batting ? statsB.batting.strikeRate.toFixed(1) : "—",
      aVal: statsA.batting && statsA.batting.balls > 0 ? statsA.batting.strikeRate : null,
      bVal: statsB.batting && statsB.batting.balls > 0 ? statsB.batting.strikeRate : null,
    },
    {
      label: "4s / 6s",
      aText: statsA.batting
        ? `${statsA.batting.fours} / ${statsA.batting.sixes}`
        : "—",
      bText: statsB.batting
        ? `${statsB.batting.fours} / ${statsB.batting.sixes}`
        : "—",
      aVal: statsA.batting ? statsA.batting.fours + statsA.batting.sixes : null,
      bVal: statsB.batting ? statsB.batting.fours + statsB.batting.sixes : null,
    },
    {
      label: "Wickets",
      aText: statsA.bowling ? String(statsA.bowling.wickets) : "—",
      bText: statsB.bowling ? String(statsB.bowling.wickets) : "—",
      aVal: statsA.bowling ? statsA.bowling.wickets : null,
      bVal: statsB.bowling ? statsB.bowling.wickets : null,
    },
    {
      label: "Economy",
      aText: statsA.bowling
        ? `${statsA.bowling.economy.toFixed(2)} (${statsA.bowling.oversDisplay})`
        : "—",
      bText: statsB.bowling
        ? `${statsB.bowling.economy.toFixed(2)} (${statsB.bowling.oversDisplay})`
        : "—",
      aVal: statsA.bowling && statsA.bowling.legalBalls > 0 ? statsA.bowling.economy : null,
      bVal: statsB.bowling && statsB.bowling.legalBalls > 0 ? statsB.bowling.economy : null,
      lowerIsBetter: true,
    },
    {
      label: "Dot Ball %",
      aText: statsA.bowling ? `${statsA.bowling.dotBallPct}%` : "—",
      bText: statsB.bowling ? `${statsB.bowling.dotBallPct}%` : "—",
      aVal: statsA.bowling ? statsA.bowling.dotBallPct : null,
      bVal: statsB.bowling ? statsB.bowling.dotBallPct : null,
    },
  ];

  return (
    <div className="border border-[#2A323B] bg-[#171C22]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2A323B] bg-[#11151A] px-3 py-2">
        <span className="inline-flex items-center gap-1.5 font-heading text-xs font-bold tracking-wider text-[#F5F7FA] uppercase">
          <Swords className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
          Player Face-Off
        </span>
        <div className="flex items-center gap-1.5">
          {creaseBatter && creaseBowler && (
            <button
              type="button"
              onClick={() => {
                setPlayerA(creaseBatter);
                setPlayerB(creaseBowler);
              }}
              className="border border-[#2A323B] bg-[#171C22] px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-[#C5F45B] uppercase hover:border-[#C5F45B]"
            >
              Live Duel
            </button>
          )}
          <span className="text-[10px] text-[#65707D] uppercase">— = N/A</span>
        </div>
      </div>

      {/* Player Selectors + Swap */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 border-b border-[#2A323B] p-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <FanAvatar name={resolvedA} avatarKey="striker" size="sm" />
          <label className="min-w-0 flex-1">
            <span className="sr-only">Player A</span>
            <select
              value={resolvedA}
              onChange={(e) => setPlayerA(e.target.value)}
              className="w-full min-w-0 border border-[#2A323B] bg-[#11151A] px-1.5 py-1 text-[11px] text-[#F5F7FA]"
            >
              {playerNames.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>

        <button
          type="button"
          onClick={() => {
            setPlayerA(resolvedB);
            setPlayerB(resolvedA);
          }}
          aria-label="Swap compared players"
          className="border border-[#2A323B] bg-[#11151A] p-1 text-[#929BA7] hover:border-[#C5F45B] hover:text-[#F5F7FA]"
        >
          <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>

        <div className="flex min-w-0 items-center gap-1.5">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Player B</span>
            <select
              value={resolvedB}
              onChange={(e) => setPlayerB(e.target.value)}
              className="w-full min-w-0 border border-[#2A323B] bg-[#11151A] px-1.5 py-1 text-[11px] text-[#F5F7FA]"
            >
              {playerNames.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <FanAvatar name={resolvedB} avatarKey="pacer" size="sm" />
        </div>
      </div>

      {/* Bi-directional Comparison Bars */}
      <div className="divide-y divide-[#2A323B]/80 px-3 py-1 text-xs tabular-nums">
        {rows.map((r) => {
          const max = Math.max(r.aVal ?? 0, r.bVal ?? 0);
          const aPct = r.aVal !== null && max > 0 ? Math.round((r.aVal / max) * 100) : 0;
          const bPct = r.bVal !== null && max > 0 ? Math.round((r.bVal / max) * 100) : 0;
          const hasBoth = r.aVal !== null && r.bVal !== null && r.aVal !== r.bVal;
          const aLeads = hasBoth && (r.lowerIsBetter ? r.aVal! < r.bVal! : r.aVal! > r.bVal!);
          const bLeads = hasBoth && (r.lowerIsBetter ? r.bVal! < r.aVal! : r.bVal! > r.aVal!);

          return (
            <div key={r.label} className="space-y-1 py-2">
              <div className="grid grid-cols-3 items-center">
                <span
                  className={`font-semibold ${
                    aLeads ? "text-[#C5F45B]" : "text-[#F5F7FA]"
                  }`}
                >
                  {r.aText}
                </span>
                <span className="text-center text-[10px] font-semibold tracking-wider text-[#65707D] uppercase">
                  {r.label}
                  {r.lowerIsBetter ? " (↓)" : ""}
                </span>
                <span
                  className={`text-right font-semibold ${
                    bLeads ? "text-[#FF7438]" : "text-[#F5F7FA]"
                  }`}
                >
                  {r.bText}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1">
                <div className="flex h-1.5 justify-end bg-[#11151A]">
                  {aPct > 0 && (
                    <div
                      className={`h-full transition-all duration-300 ${
                        aLeads ? "bg-[#C5F45B]" : "bg-[#C5F45B]/50"
                      }`}
                      style={{ width: `${aPct}%` }}
                    />
                  )}
                </div>
                <div className="flex h-1.5 justify-start bg-[#11151A]">
                  {bPct > 0 && (
                    <div
                      className={`h-full transition-all duration-300 ${
                        bLeads ? "bg-[#FF7438]" : "bg-[#FF7438]/50"
                      }`}
                      style={{ width: `${bPct}%` }}
                    />
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
