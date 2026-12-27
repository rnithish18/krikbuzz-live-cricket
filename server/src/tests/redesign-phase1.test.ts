import { describe, expect, it } from "vitest";
import { TEAM_A_PLAYERS, TEAM_B_PLAYERS, reduce, type BallRecord } from "@krikbuzz/shared";

function ball(overrides: Partial<BallRecord> & { seq: number }): BallRecord {
  return {
    matchId: "demo",
    cycle: 1,
    innings: 1,
    over: 1,
    ballNumber: 1,
    batter: TEAM_A_PLAYERS[0],
    nonStriker: TEAM_A_PLAYERS[1],
    bowler: TEAM_B_PLAYERS[6],
    batterRuns: 0,
    extraType: "NONE",
    extraRuns: 0,
    isWicket: false,
    dismissalType: null,
    strikerOut: true,
    timestamp: "2026-12-27T06:00:00.000Z",
    ...overrides,
  };
}

describe("Redesign Phase 1 — reduce(balls) full scorecard rules", () => {
  it("computes maidens (byes/leg-byes preserve maiden, wides spoil maiden), extras, dismissalBowler, and fallOfWickets", () => {
    const balls: BallRecord[] = [
      // Over 1: 5 dots + 1 leg bye -> MAIDEN for bowler 1, 0 batter runs, 1 leg bye extra
      ball({ seq: 1, over: 1, ballNumber: 1, batterRuns: 0 }),
      ball({ seq: 2, over: 1, ballNumber: 2, batterRuns: 0 }),
      ball({ seq: 3, over: 1, ballNumber: 3, batterRuns: 0 }),
      ball({ seq: 4, over: 1, ballNumber: 4, batterRuns: 0 }),
      ball({ seq: 5, over: 1, ballNumber: 5, batterRuns: 0 }),
      ball({ seq: 6, over: 1, ballNumber: 6, extraType: "LEG_BYE", extraRuns: 1 }),

      // Over 2 (different bowler): 4, 6, wide, caught wicket, dot, run out (not bowler wicket), bye
      ball({ seq: 7, over: 2, ballNumber: 1, bowler: TEAM_B_PLAYERS[7], batterRuns: 4 }),
      ball({ seq: 8, over: 2, ballNumber: 2, bowler: TEAM_B_PLAYERS[7], batterRuns: 6 }),
      ball({ seq: 9, over: 2, ballNumber: 3, bowler: TEAM_B_PLAYERS[7], extraType: "WIDE", extraRuns: 1 }),
      ball({
        seq: 10,
        over: 2,
        ballNumber: 3,
        bowler: TEAM_B_PLAYERS[7],
        isWicket: true,
        dismissalType: "CAUGHT",
        strikerOut: true,
      }),
      ball({
        seq: 11,
        over: 2,
        ballNumber: 4,
        batter: TEAM_A_PLAYERS[2],
        bowler: TEAM_B_PLAYERS[7],
        batterRuns: 0,
      }),
      ball({
        seq: 12,
        over: 2,
        ballNumber: 5,
        batter: TEAM_A_PLAYERS[2],
        nonStriker: TEAM_A_PLAYERS[1],
        bowler: TEAM_B_PLAYERS[7],
        isWicket: true,
        dismissalType: "RUN_OUT",
        strikerOut: false,
      }),
      ball({
        seq: 13,
        over: 2,
        ballNumber: 6,
        batter: TEAM_A_PLAYERS[2],
        nonStriker: TEAM_A_PLAYERS[3],
        bowler: TEAM_B_PLAYERS[7],
        extraType: "BYE",
        extraRuns: 2,
      }),

      // Over 3 (innings 2 starts for team B): quick 6
      ball({
        seq: 14,
        innings: 2,
        over: 1,
        ballNumber: 1,
        batter: TEAM_B_PLAYERS[0],
        nonStriker: TEAM_B_PLAYERS[1],
        bowler: TEAM_A_PLAYERS[6],
        batterRuns: 6,
      }),
    ];

    const card = reduce(balls, 1);
    const inn1 = card.innings.find((i) => i.innings === 1)!;
    expect(inn1.runs).toBe(14); // 1 lb + 4 + 6 + 1 wd + 2 b
    expect(inn1.wickets).toBe(2);
    expect(inn1.legalBalls).toBe(12);
    expect(inn1.oversDisplay).toBe("2.0");
    expect(inn1.extras).toEqual({
      total: 4,
      wides: 1,
      noBalls: 0,
      byes: 2,
      legByes: 1,
    });

    const bw1 = inn1.bowlers.find((b) => b.name === TEAM_B_PLAYERS[6])!;
    expect(bw1.maidens).toBe(1);
    expect(bw1.runsConceded).toBe(0);
    expect(bw1.wickets).toBe(0);

    const bw2 = inn1.bowlers.find((b) => b.name === TEAM_B_PLAYERS[7])!;
    expect(bw2.maidens).toBe(0);
    expect(bw2.runsConceded).toBe(11); // 4 + 6 + 1 wd (byes excluded)
    expect(bw2.wickets).toBe(1); // RUN_OUT excluded
    expect(bw2.wides).toBe(1);

    const bat0 = inn1.batters.find((b) => b.name === TEAM_A_PLAYERS[0])!;
    expect(bat0.runs).toBe(10);
    expect(bat0.fours).toBe(1);
    expect(bat0.sixes).toBe(1);
    expect(bat0.dismissalType).toBe("CAUGHT");
    expect(bat0.dismissalBowler).toBe(TEAM_B_PLAYERS[7]);

    const bat1 = inn1.batters.find((b) => b.name === TEAM_A_PLAYERS[1])!;
    expect(bat1.isOut).toBe(true);
    expect(bat1.dismissalType).toBe("RUN_OUT");
    expect(bat1.dismissalBowler).toBeNull();

    expect(inn1.fallOfWickets).toEqual([
      {
        wicketNumber: 1,
        runs: 12,
        oversDisplay: "1.3",
        batter: TEAM_A_PLAYERS[0],
        dismissalType: "CAUGHT",
        bowler: TEAM_B_PLAYERS[7],
        seq: 10,
      },
      {
        wicketNumber: 2,
        runs: 12,
        oversDisplay: "1.5",
        batter: TEAM_A_PLAYERS[1],
        dismissalType: "RUN_OUT",
        bowler: TEAM_B_PLAYERS[7],
        seq: 12,
      },
    ]);

    expect(card.target).toBe(15);
    expect(card.currentInnings).toBe(2);
    expect(TEAM_A_PLAYERS).toHaveLength(11);
    expect(TEAM_B_PLAYERS).toHaveLength(11);
  });
});
