import { Activity, Flame, Users, TrendingUp, BarChart2 } from "lucide-react";
import type {
  MomentumSnapshot,
  WinProbabilitySnapshot,
} from "@krikbuzz/shared";
import type { AnalyticsApiResponse } from "../api/client";

export function StadiumPulseCard({
  fanCount,
  analytics,
  reactions,
}: {
  fanCount: number;
  analytics?: AnalyticsApiResponse;
  reactions: Record<string, number>;
}) {
  const totalReactions = Object.values(reactions).reduce((a, b) => a + b, 0);
  const topReaction = Object.entries(reactions).sort((a, b) => b[1] - a[1])[0];

  return (
    <div className="border border-[#2A323B] bg-[#171C22] p-3">
      <div className="mb-2.5 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 font-heading text-xs font-bold tracking-wider text-[#F5F7FA] uppercase">
          <Activity className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
          Stadium Pulse
        </span>
        <span className="border border-[#2A323B] bg-[#11151A] px-1.5 py-0.5 text-[9px] font-semibold tracking-wider text-[#C5F45B] uppercase">
          Measured
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2 tabular-nums">
        <div className="border border-[#2A323B] bg-[#11151A] p-2">
          <div className="flex items-center gap-1 text-[10px] text-[#929BA7] uppercase">
            <Users className="h-3 w-3 text-[#C5F45B]" aria-hidden="true" />
            Live
          </div>
          <div className="mt-0.5 font-display text-2xl leading-none font-bold text-[#F5F7FA]">
            {fanCount}
          </div>
        </div>
        <div className="border border-[#2A323B] bg-[#11151A] p-2">
          <div className="flex items-center gap-1 text-[10px] text-[#929BA7] uppercase">
            <Flame className="h-3 w-3 text-[#FF7438]" aria-hidden="true" />
            Reacts
          </div>
          <div className="mt-0.5 font-display text-2xl leading-none font-bold text-[#F5F7FA]">
            {totalReactions}
          </div>
        </div>
        <div className="border border-[#2A323B] bg-[#11151A] p-2">
          <div className="text-[10px] text-[#929BA7] uppercase">Picks</div>
          <div className="mt-0.5 font-display text-2xl leading-none font-bold text-[#F5F7FA]">
            {analytics?.participation.cyclePredictions ?? 0}
          </div>
        </div>
      </div>
      {topReaction && topReaction[1] > 0 && (
        <p className="mt-2 text-[11px] text-[#929BA7]">
          Trending reaction:{" "}
          <span className="font-semibold text-[#C5F45B]">{topReaction[0]}</span>{" "}
          <span className="tabular-nums">({topReaction[1]} in last 15m)</span>
        </p>
      )}
    </div>
  );
}

export function MomentumCard({ momentum }: { momentum: MomentumSnapshot }) {
  const pct = Math.max(0, Math.min(100, Math.round((momentum.index + 100) / 2)));
  const tone =
    momentum.label === "Batting Surge"
      ? "text-[#C5F45B] border-[#C5F45B]/60 bg-[#C5F45B]/10"
      : momentum.label === "Bowling Pressure"
        ? "text-[#FF7438] border-[#FF7438]/60 bg-[#FF7438]/10"
        : "text-[#929BA7] border-[#2A323B] bg-[#11151A]";

  return (
    <div className="border border-[#2A323B] bg-[#171C22] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-heading text-xs font-bold tracking-wider text-[#F5F7FA] uppercase">
          <TrendingUp className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
          Momentum Meter
        </span>
        <span className={`border px-1.5 py-0.5 text-[10px] font-bold uppercase ${tone}`}>
          {momentum.label}
        </span>
      </div>

      <div className="relative h-2.5 w-full bg-[#202730]">
        <div
          className="h-full bg-[#C5F45B] transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 bg-[#090B0E]"
        />
      </div>
      <div className="mt-1 flex justify-between text-[10px] tabular-nums text-[#65707D] uppercase">
        <span>Bowling</span>
        <span>Index {momentum.index > 0 ? `+${momentum.index}` : momentum.index}</span>
        <span>Batting</span>
      </div>

      <ul className="mt-2 space-y-1 text-[11px] text-[#929BA7]">
        {momentum.reasons.map((r, i) => (
          <li key={i} className="leading-snug">
            · {r}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function WinProbabilityCard({
  prob,
  battingShort,
  bowlingShort,
}: {
  prob: WinProbabilitySnapshot;
  battingShort: string;
  bowlingShort: string;
}) {
  return (
    <div className="border border-[#2A323B] bg-[#171C22] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-heading text-xs font-bold tracking-wider text-[#F5F7FA] uppercase">
          <BarChart2 className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
          Win Probability
        </span>
        <span className="border border-[#2A323B] bg-[#11151A] px-1.5 py-0.5 text-[9px] font-semibold tracking-wider text-[#929BA7] uppercase">
          Estimate · {prob.confidence}
        </span>
      </div>

      <div className="mb-1.5 flex items-baseline justify-between tabular-nums">
        <div>
          <span className="text-[11px] font-semibold text-[#C5F45B] uppercase">
            {battingShort}
          </span>
          <span className="ml-1.5 font-display text-2xl font-extrabold text-[#F5F7FA]">
            {prob.battingPct}%
          </span>
        </div>
        <div>
          <span className="mr-1.5 font-display text-2xl font-extrabold text-[#FF7438]">
            {prob.bowlingPct}%
          </span>
          <span className="text-[11px] font-semibold text-[#FF7438] uppercase">
            {bowlingShort}
          </span>
        </div>
      </div>

      <div className="flex h-2 w-full overflow-hidden bg-[#202730]">
        <div
          className="h-full bg-[#C5F45B] transition-all duration-300"
          style={{ width: `${prob.battingPct}%` }}
        />
        <div
          className="h-full bg-[#FF7438] transition-all duration-300"
          style={{ width: `${prob.bowlingPct}%` }}
        />
      </div>

      <ul className="mt-2 space-y-1 text-[11px] text-[#929BA7]">
        {prob.factors.map((f, i) => (
          <li key={i}>· {f}</li>
        ))}
      </ul>
      <p className="mt-1.5 text-[10px] text-[#65707D]">
        Model: {prob.model} · Estimates only, not official odds.
      </p>
    </div>
  );
}
