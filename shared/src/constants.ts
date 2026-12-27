export const DEMO_MATCH_ID = "demo";

// Single source of truth for over numbering (1-indexed everywhere)
export const OVER_START = 1;
export const OVERS_PER_INNINGS = 20;
export const BALLS_PER_OVER = 6;
export const MAX_WICKETS = 10;

export const USER_ROLES = ["fan", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const EXTRA_TYPES = ["NONE", "WIDE", "NO_BALL", "BYE", "LEG_BYE"] as const;
export type ExtraType = (typeof EXTRA_TYPES)[number];

export const DISMISSAL_TYPES = [
  "BOWLED",
  "CAUGHT",
  "LBW",
  "STUMPED",
  "HIT_WICKET",
  "RUN_OUT",
] as const;
export type DismissalType = (typeof DISMISSAL_TYPES)[number];

export const PREDICTION_BUCKETS = ["0-5", "6-10", "11+"] as const;
export type PredictionBucket = (typeof PREDICTION_BUCKETS)[number];

export const ASK_INTENTS = [
  "top_scorer",
  "best_bowler",
  "score",
  "run_rate",
  "wickets",
  "last_over",
  "partnership",
  "boundaries",
] as const;
export type AskIntent = (typeof ASK_INTENTS)[number];

export const UNVERIFIED_ANSWER =
  "I couldn't verify that from the available match data.";

// Single source of truth for the fictional simulated T20 rosters.
export const TEAM_A_PLAYERS = [
  "A. Rao",
  "K. Verma",
  "D. Nair",
  "S. Kulkarni",
  "R. Menon",
  "V. Joshi",
  "P. Deshmukh",
  "T. Subramanian",
  "N. Chawla",
  "M. Rathore",
  "H. Bhandari",
] as const;

export const TEAM_B_PLAYERS = [
  "R. Iyer",
  "A. Sharma",
  "J. Gill",
  "K. Pillai",
  "S. Reddy",
  "M. Chatterjee",
  "V. Malhotra",
  "N. Krishnan",
  "D. Patel",
  "G. Bhatia",
  "P. Das",
] as const;
