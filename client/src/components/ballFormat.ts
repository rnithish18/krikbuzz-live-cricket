import { ballTotalRuns, isBallLegal, type BallRecord } from "@krikbuzz/shared";

export interface BallBadgeMeta {
  code: string;
  label: string;
  cls: string;
}

export function getBallBadge(ball: BallRecord): BallBadgeMeta {
  if (ball.isWicket) {
    return {
      code: "W",
      label: `Wicket (${ball.dismissalType ?? "OUT"})`,
      cls: "bg-[#FF7438] text-[#090B0E] border-[#FF7438] font-bold",
    };
  }
  if (ball.extraType === "WIDE") {
    return {
      code: ball.extraRuns > 1 ? `WD+${ball.extraRuns - 1}` : "WD",
      label: `Wide, ${ball.extraRuns} extra`,
      cls: "bg-[#11151A] text-[#FF7438] border-[#FF7438]/70 font-semibold",
    };
  }
  if (ball.extraType === "NO_BALL") {
    const total = ballTotalRuns(ball);
    return {
      code: total > 1 ? `NB+${total - 1}` : "NB",
      label: `No ball, ${total} total`,
      cls: "bg-[#11151A] text-[#FF7438] border-[#FF7438]/70 font-semibold",
    };
  }
  if (ball.extraType === "BYE") {
    return {
      code: `${ball.extraRuns}B`,
      label: `${ball.extraRuns} bye`,
      cls: "bg-[#11151A] text-[#929BA7] border-[#272E37] font-semibold",
    };
  }
  if (ball.extraType === "LEG_BYE") {
    return {
      code: `${ball.extraRuns}LB`,
      label: `${ball.extraRuns} leg bye`,
      cls: "bg-[#11151A] text-[#929BA7] border-[#272E37] font-semibold",
    };
  }
  if (ball.batterRuns === 6) {
    return {
      code: "6",
      label: "Six runs",
      cls: "bg-[#C5F45B] text-[#090B0E] border-[#C5F45B] font-extrabold",
    };
  }
  if (ball.batterRuns === 4) {
    return {
      code: "4",
      label: "Four runs",
      cls: "bg-[#C5F45B]/15 text-[#C5F45B] border-[#C5F45B] font-bold",
    };
  }
  if (ball.batterRuns === 0) {
    return {
      code: "0",
      label: "Dot ball",
      cls: "bg-[#11151A] text-[#929BA7] border-[#272E37] font-medium",
    };
  }
  return {
    code: String(ball.batterRuns),
    label: `${ball.batterRuns} run${ball.batterRuns === 1 ? "" : "s"}`,
    cls: "bg-[#171C22] text-[#F5F7FA] border-[#272E37] font-semibold",
  };
}

export function describeBallOutcome(ball: BallRecord): string {
  const legal = isBallLegal(ball.extraType);
  if (ball.isWicket) {
    return `OUT · ${(ball.dismissalType ?? "BOWLED").replace("_", " ")}`;
  }
  if (!legal) {
    return `${ball.extraType.replace("_", " ")} (+${ballTotalRuns(ball)})`;
  }
  if (ball.extraType === "BYE" || ball.extraType === "LEG_BYE") {
    return `${ball.extraRuns} ${ball.extraType.replace("_", " ")}`;
  }
  if (ball.batterRuns === 6) return "SIX";
  if (ball.batterRuns === 4) return "FOUR";
  if (ball.batterRuns === 0) return "DOT";
  return `${ball.batterRuns} RUN${ball.batterRuns === 1 ? "" : "S"}`;
}
