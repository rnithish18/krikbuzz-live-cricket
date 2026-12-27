import { Activity } from "lucide-react";
import { ballTotalRuns, type BallRecord } from "@krikbuzz/shared";

interface PulseLineProps {
  balls: readonly BallRecord[];
  selectedSeq: number | null;
  onSelectBall: (ball: BallRecord) => void;
}

export function PulseLine({
  balls,
  selectedSeq,
  onSelectBall,
}: PulseLineProps) {
  const recent = balls.slice(-36);
  const width = 560;
  const height = 108;
  const padX = 16;
  const midY = 58;

  if (recent.length === 0) {
    return (
      <div className="border border-[#272E37] bg-[#171C22] p-3">
        <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-[#929BA7] uppercase">
          <Activity className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
          Pulse Line
        </div>
        <p className="py-5 text-center text-xs text-[#929BA7]">
          No deliveries yet in this innings.
        </p>
      </div>
    );
  }

  const step =
    recent.length === 1 ? 0 : (width - padX * 2) / (recent.length - 1);

  const points = recent.map((b, idx) => {
    const x = padX + idx * step;
    const total = ballTotalRuns(b);
    let y = midY;
    if (b.isWicket) {
      y = height - 16; // sharp downward drop for wicket
    } else if (b.batterRuns >= 6) {
      y = 16; // peak spike for six
    } else if (b.batterRuns >= 4) {
      y = 26; // boundary spike
    } else if (total > 0) {
      y = midY - Math.min(22, total * 8);
    } else {
      y = midY + 2;
    }
    return { ball: b, x, y, total };
  });

  const polyline = points.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ");

  return (
    <div className="border border-[#272E37] bg-[#171C22] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-[#F5F7FA] uppercase">
          <Activity className="h-3.5 w-3.5 text-[#C5F45B]" aria-hidden="true" />
          Pulse Line
        </span>
        <span className="text-[10px] text-[#929BA7]">
          Tap spike to open ball ·{" "}
          <span className="text-[#C5F45B]">UP 4/6</span> ·{" "}
          <span className="text-[#FF7438]">DROP W</span>
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[108px] w-full select-none bg-[#11151A]"
        role="img"
        aria-label={`Innings Pulse Line showing the last ${recent.length} deliveries. Boundaries spike upward, wickets drop downward.`}
      >
        {/* Baseline grid */}
        <line x1={padX} y1={midY} x2={width - padX} y2={midY} stroke="#272E37" strokeDasharray="3 3" />
        <line x1={padX} y1={20} x2={width - padX} y2={20} stroke="#272E37" strokeOpacity="0.45" />
        <line x1={padX} y1={height - 16} x2={width - padX} y2={height - 16} stroke="#272E37" strokeOpacity="0.45" />

        {/* Heartbeat line */}
        <polyline
          fill="none"
          stroke="#929BA7"
          strokeWidth="1.75"
          points={polyline}
        />

        {/* Interactive nodes */}
        {points.map(({ ball, x, y, total }) => {
          const isSelected = selectedSeq === ball.seq;
          const isSix = ball.batterRuns >= 6 && !ball.isWicket;
          const isFour = ball.batterRuns === 4 && !ball.isWicket;
          const fill = ball.isWicket
            ? "#FF7438"
            : isSix || isFour
              ? "#C5F45B"
              : "#F5F7FA";
          const radius = isSelected ? 6.5 : ball.isWicket || isSix || isFour ? 4.5 : 2.6;
          return (
            <g
              key={ball.seq}
              role="button"
              tabIndex={0}
              aria-label={`Ball ${ball.over}.${ball.ballNumber}, seq ${ball.seq}, ${ball.isWicket ? "Wicket" : `${total} runs`}`}
              onClick={() => onSelectBall(ball)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectBall(ball);
                }
              }}
              className="cursor-pointer focus:outline-none"
            >
              {/* Generous tap target */}
              <circle cx={x} cy={y} r={12} fill="transparent" />
              {ball.isWicket ? (
                <polygon
                  points={`${x},${y - 6} ${x + 6},${y} ${x},${y + 6} ${x - 6},${y}`}
                  fill={fill}
                  stroke={isSelected ? "#F5F7FA" : "#090B0E"}
                  strokeWidth={isSelected ? 2 : 1}
                />
              ) : (
                <circle
                  cx={x}
                  cy={y}
                  r={radius}
                  fill={fill}
                  stroke={isSelected ? "#F5F7FA" : "#090B0E"}
                  strokeWidth={isSelected ? 2 : 1}
                />
              )}
              {(ball.isWicket || isSix || isFour) && (
                <text
                  x={x}
                  y={ball.isWicket ? y + 14 : y - 7}
                  textAnchor="middle"
                  fill={fill}
                  fontSize="9"
                  fontWeight="700"
                  fontFamily="Barlow Condensed, sans-serif"
                >
                  {ball.isWicket ? "W" : isSix ? "6" : "4"}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
