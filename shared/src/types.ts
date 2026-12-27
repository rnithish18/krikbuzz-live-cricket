import type {
  DismissalType,
  ExtraType,
  PredictionBucket,
  UserRole,
} from "./constants.js";

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt?: string;
}

export interface AuthResponse {
  token: string;
  user: PublicUser;
}

export interface BallRecord {
  matchId: string;
  seq: number;
  cycle: number;
  innings: number;
  over: number;
  ballNumber: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  batterRuns: number;
  extraType: ExtraType;
  extraRuns: number;
  isWicket: boolean;
  dismissalType: DismissalType | null;
  strikerOut?: boolean;
  commentary?: string;
  commentarySource?: "TEMPLATE" | "LLM";
  timestamp: string;
}

export interface MatchSummary {
  id: string;
  name: string;
  tournament: string;
  teamA: string;
  teamB: string;
  teamAShort: string;
  teamBShort: string;
  oversPerInnings: number;
  isSimulated: boolean;
  label: "simulated" | "live";
  status: "LIVE" | "COMPLETED";
  currentCycle: number;
  currentInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  simulatorEnabled: boolean;
}

export interface BallWsEvent extends BallRecord {
  type: "ball";
  totalRuns: number;
  isLegal: boolean;
}

export interface CommentaryWsEvent {
  type: "commentary";
  matchId: string;
  ballSeq: number;
  content: string;
  source: "TEMPLATE" | "LLM";
}

export interface ChatWsEvent {
  type: "chat";
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  replyToId?: string | null;
  isPinned?: boolean;
  createdAt: string;
}

export interface PredictionLockWsEvent {
  type: "prediction_scored";
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  actualRuns: number;
  actualBucket: PredictionBucket;
}

export interface FanCountWsEvent {
  type: "fans";
  matchId: string;
  count: number;
}

export interface ReactionWsEvent {
  type: "reaction";
  matchId: string;
  code: string;
  counts: Record<string, number>;
}

export interface PollUpdateWsEvent {
  type: "poll_update";
  matchId: string;
  pollId: string;
  voteCounts: number[];
  totalVotes: number;
}

export interface ChatPinWsEvent {
  type: "chat_pin";
  matchId: string;
  messageId: string;
  isPinned: boolean;
}

export interface TypingWsEvent {
  type: "typing";
  matchId: string;
  userId: string;
  userName: string;
  isTyping: boolean;
  expiresAt: number;
}

export type WsEvent =
  | BallWsEvent
  | CommentaryWsEvent
  | ChatWsEvent
  | PredictionLockWsEvent
  | FanCountWsEvent
  | ReactionWsEvent
  | PollUpdateWsEvent
  | ChatPinWsEvent
  | TypingWsEvent;
