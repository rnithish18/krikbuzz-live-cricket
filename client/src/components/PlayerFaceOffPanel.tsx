import { useMemo, useState } from "react";
import { Swords } from "lucide-react";
import {
  computePlayerFaceOff,
  type BallRecord,
  type MatchScorecard,
} from "@krikbuzz/shared";
import { FanAvatar } from "./DesignPrimitives";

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
  const [playerB, setPlayerB] = useState<string>(playerNames[1] ?? playerNames[0] ?? "");

  const resolvedA = playerNames.includes(playerA) ? playerA : (playerNames[0] ?? "");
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

  const rows: Array<{ label: string; a: string; b: string }> = [
    { label: "Runs", a: statsA.batting ? String(statsA.batting.runs) : "—", b: statsB.batting ? String(statsB.batting.runs) : "—" },
    { label: "Balls", a: statsA.batting ? String(statsA.batting.balls) : "—", b: statsB.batting ? String(statsB.batting.balls) : "—" },
    { label: "Strike Rate", a: statsA.batting ? statsA.batting.strikeRate.toFixed(1) : "—", b: statsB.batting ? statsB.batting.strikeRate.toFixed(1) : "—" },
    { label: "4s / 6s", a: statsA.batting ? `${statsA.batting.fours} / ${statsA.batting.sixes}` : "—", b: statsB.batting ? `${statsB.batting.fours} / ${statsB.batting.sixes}` : "—" },
    { label: "Wickets", a: statsA.bowling ? String(statsA.bowling.wickets) : "—", b: statsB.bowling ? String(statsB.bowling.wickets) : "—" },
    { label: "Overs / Econ", a: statsA.bowling ? `${statsA.bowling.oversDisplay} (${statsA.bowling.economy.toFixed(2)})` : "—", b: statsB.bowling ? `${statsB.bowling.oversDisplay} (${statsB.bowling.economy.toFixed(2)})` : "—" },
    { label: "Dot Ball %", a: statsA.bowling ? `${statsA.bowling.dotBallPct}%` : "—", b: statsB.bowling ? `${statsB.bowling.dotBallPct}%` : "—" },
  ];

  return (
    <div className="border border-[#2A323B] bg-[#171C22]">
      <div className="flex items-center justify-between border-b border-[#2A323B] bg-[#11151A] px-3 py-2">
        <span className="inline-flex items-center gap-1.5 font-heading text-xs font-bold tracking-wider text-[#F5F7FA] uppercase">
          <Swords className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
          Player Face-Off
        </span>
        <span className="text-[10px] text-[#65707D] uppercase">— = not recorded</span>
      </div>

      <div className="grid grid-cols-2 gap-2 border-b border-[#2A323B] p-3">
        <div className="flex items-center gap-2">
          <FanAvatar name={resolvedA} avatarKey="striker" />
          <label className="min-w-0 flex-1">
            <span className="sr-only">Player A</span>
            <select
              value={resolvedA}
              onChange={(e) => setPlayerA(e.target.value)}
              className="w-full border border-[#2A323B] bg-[#11151A] px-2 py-1 text-xs text-[#F5F7FA]"
            >
              {playerNames.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex items-center gap-2">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Player B</span>
            <select
              value={resolvedB}
              onChange={(e) => setPlayerB(e.target.value)}
              className="w-full border border-[#2A323B] bg-[#11151A] px-2 py-1 text-xs text-[#F5F7FA]"
            >
              {playerNames.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </label>
          <FanAvatar name={resolvedB} avatarKey="pacer" />
        </div>
      </div>

      <div className="divide-y divide-[#2A323B] text-xs tabular-nums">
        {rows.map((r) => (
          <div key={r.label} className="grid grid-cols-3 items-center px-3 py-2">
            <span className="font-semibold text-[#C5F45B]">{r.a}</span>
            <span className="text-center text-[10px] font-semibold tracking-wider text-[#929BA7] uppercase">
              {r.label}
            </span>
            <span className="text-right font-semibold text-[#FF7438]">{r.b}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
