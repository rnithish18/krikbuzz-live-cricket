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
