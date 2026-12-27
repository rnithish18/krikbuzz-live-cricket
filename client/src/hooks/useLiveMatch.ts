import { useCallback, useEffect, useRef, useState } from "react";
import { ballTotalRuns, type BallRecord, type BallWsEvent, type WsEvent } from "@krikbuzz/shared";
import type { ChatMessageItem } from "../api/client";
import { MOTION_DURATION_MS } from "../motion/motionTokens";

export type WsStatus = "connecting" | "live" | "reconnecting" | "offline";

export interface BurstEvent {
  id: number;
  kind: "WICKET" | "SIX" | "FOUR" | "OVER_END" | "INNINGS_CHANGE";
  headline: string;
  subline: string;
  seq: number;
  holdMs: number;
  overRuns?: number;
  overWickets?: number;
  innings?: number;
}

export interface UseLiveMatchOptions {
  matchId: string;
  initialBalls: BallRecord[];
  initialSince?: number;
  connectEnabled?: boolean;
  onChat?: (msg: ChatMessageItem) => void;
  onPredictionScored?: () => void;
  onReaction?: (code: string, counts: Record<string, number>) => void;
  onPollUpdate?: (pollId: string, voteCounts: number[], totalVotes: number) => void;
  onChatPin?: (messageId: string, isPinned: boolean) => void;
  onLiveEvent?: (ev: BallWsEvent) => void;
}

export interface TypingUser {
  userId: string;
  userName: string;
  expiresAt: number;
}

export interface UseLiveMatchState {
  balls: BallRecord[];
  fanCount: number;
  status: WsStatus;
  lastSeq: number;
  lastLiveSeq: number | null;
  lastUpdatedAt: string | null;
  missedCount: number;
  catchUpQueue: BallRecord[];
  typingUsers: TypingUser[];
  burst: BurstEvent | null;
  announcement: { politeness: "polite" | "assertive"; text: string; seq: number } | null;
  dismissCatchUp: () => void;
  consumeNextCatchUp: () => BallRecord | null;
  sendTyping: (userName: string, isTyping: boolean, userId?: string) => void;
  clearBurst: () => void;
}

function buildWsUrl(matchId: string, since: number): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
}

export function useLiveMatch({
  matchId,
  initialBalls,
  initialSince = 0,
  connectEnabled = true,
  onChat,
  onPredictionScored,
  onReaction,
  onPollUpdate,
  onChatPin,
  onLiveEvent,
}: UseLiveMatchOptions): UseLiveMatchState {
  const [balls, setBalls] = useState<BallRecord[]>(initialBalls);
  const [fanCount, setFanCount] = useState<number>(1);
  const [status, setStatus] = useState<WsStatus>(
    typeof navigator !== "undefined" && !navigator.onLine
      ? "offline"
      : "connecting"
  );
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(
    initialBalls.length > 0 ? initialBalls[initialBalls.length - 1]!.timestamp : null
  );
  const [missedQueue, setMissedQueue] = useState<BallRecord[]>([]);
  const [typingUsers, setTypingUsers] = useState<TypingUser[]>([]);
  const [burst, setBurst] = useState<BurstEvent | null>(null);
  const [lastLiveSeq, setLastLiveSeq] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState<{
    politeness: "polite" | "assertive";
    text: string;
    seq: number;
  } | null>(null);

  const bySeqRef = useRef<Map<number, BallRecord>>(new Map());
  const celebratedSeqsRef = useRef<Set<number>>(new Set());
  const lastInningsKeyRef = useRef<string | null>(null);
  const lastSeqRef = useRef<number>(0);
  const hasConnectedOnceRef = useRef<boolean>(false);
  const reconnectingRef = useRef<boolean>(false);
  const missedBurstRef = useRef<BallRecord[]>([]);
  const burstFlushTimerRef = useRef<number | null>(null);
  const burstIdRef = useRef<number>(0);
  const onChatRef = useRef(onChat);
  const onScoredRef = useRef(onPredictionScored);
  const onReactionRef = useRef(onReaction);
  const onPollUpdateRef = useRef(onPollUpdate);
  const onChatPinRef = useRef(onChatPin);
  const onLiveEventRef = useRef(onLiveEvent);
  const initialSinceRef = useRef(initialSince);
  const wsRef = useRef<WebSocket | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const retryDelayRef = useRef<number>(600);
  const initializedRef = useRef<boolean>(false);

  onChatRef.current = onChat;
  onScoredRef.current = onPredictionScored;
  onReactionRef.current = onReaction;
  onPollUpdateRef.current = onPollUpdate;
  onChatPinRef.current = onChatPin;
  onLiveEventRef.current = onLiveEvent;
  initialSinceRef.current = initialSince;

  // Hydrate initial DB balls once (never overwriting newer live WS balls).
  useEffect(() => {
    if (initialBalls.length === 0) return;
    let changed = false;
    for (const b of initialBalls) {
      if (!bySeqRef.current.has(b.seq)) {
        bySeqRef.current.set(b.seq, b);
        if (b.seq > lastSeqRef.current) lastSeqRef.current = b.seq;
        changed = true;
      }
    }
    if (changed || !initializedRef.current) {
      initializedRef.current = true;
      const sorted = [...bySeqRef.current.values()].sort((a, b) => a.seq - b.seq);
      setBalls(sorted);
      const last = sorted[sorted.length - 1];
      if (last) {
        setLastUpdatedAt(last.timestamp);
        if (lastInningsKeyRef.current === null) {
          lastInningsKeyRef.current = `${last.cycle}:${last.innings}`;
        }
      }
      // Mark all initially hydrated deliveries as already seen so they never replay celebrations.
      for (const b of sorted) celebratedSeqsRef.current.add(b.seq);
    }
  }, [initialBalls]);

  const flushMissedBanner = useCallback(() => {
    const captured = missedBurstRef.current;
    missedBurstRef.current = [];
    if (captured.length === 0) return;
    // Deduplicate strictly by seq and preserve ascending delivery order.
    const unique = new Map<number, BallRecord>();
    for (const b of captured) unique.set(b.seq, b);
    const ordered = [...unique.values()].sort((a, b) => a.seq - b.seq);
    if (ordered.length >= 1) {
      setMissedQueue(ordered);
    }
  }, []);

  const triggerFeedback = useCallback((ev: BallWsEvent) => {
    // Strictly prevent duplicate celebrations if a WS event is ever repeated.
    if (celebratedSeqsRef.current.has(ev.seq)) return;
    celebratedSeqsRef.current.add(ev.seq);
    if (celebratedSeqsRef.current.size > 600) {
      const oldest = celebratedSeqsRef.current.values().next().value;
      if (typeof oldest === "number") celebratedSeqsRef.current.delete(oldest);
    }

    const nextId = ++burstIdRef.current;
    const inningsKey = `${ev.cycle}:${ev.innings}`;
    const prevKey = lastInningsKeyRef.current;
    lastInningsKeyRef.current = inningsKey;

    if (prevKey !== null && prevKey !== inningsKey) {
      setBurst({
        id: nextId,
        kind: "INNINGS_CHANGE",
        headline:
          ev.innings === 2
            ? "INNINGS 2 · CHASE ON"
            : `NEW CYCLE · C${ev.cycle} INN ${ev.innings}`,
        subline: `${ev.batter} walks out to face ${ev.bowler}`,
        seq: ev.seq,
        holdMs: MOTION_DURATION_MS.inningsBannerHold,
        innings: ev.innings,
      });
      setAnnouncement({
        politeness: "polite",
        text:
          ev.innings === 2
            ? `Innings 2 underway. ${ev.batter} facing ${ev.bowler}.`
            : `New match cycle ${ev.cycle}, innings ${ev.innings} underway.`,
        seq: ev.seq,
      });
      return;
    }

    if (ev.isWicket) {
      const how = (ev.dismissalType ?? "OUT").replace("_", " ");
      setBurst({
        id: nextId,
        kind: "WICKET",
        headline: "WICKET",
        subline: `${ev.batter} ${how} · ${ev.bowler} (${ev.over}.${ev.ballNumber})`,
        seq: ev.seq,
        holdMs: MOTION_DURATION_MS.wicketBannerHold,
      });
      setAnnouncement({
        politeness: "assertive",
        text: `Wicket! ${ev.batter} out ${how}, bowled by ${ev.bowler}, over ${ev.over}.${ev.ballNumber}.`,
        seq: ev.seq,
      });
      try {
        navigator.vibrate?.([110, 40, 140]);
      } catch {
        // unsupported
      }
      return;
    }

    if (ev.batterRuns === 6) {
      setBurst({
        id: nextId,
        kind: "SIX",
        headline: "MAXIMUM · SIX",
        subline: `${ev.batter} off ${ev.bowler} (${ev.over}.${ev.ballNumber})`,
        seq: ev.seq,
        holdMs: MOTION_DURATION_MS.sixBannerHold,
      });
      setAnnouncement({
        politeness: "polite",
        text: `Six! ${ev.batter} hits ${ev.bowler} for six.`,
        seq: ev.seq,
      });
      try {
        navigator.vibrate?.(70);
      } catch {
        // unsupported
      }
      return;
    }

    if (ev.batterRuns === 4) {
      setBurst({
        id: nextId,
        kind: "FOUR",
        headline: "FOUR · BOUNDARY",
        subline: `${ev.batter} off ${ev.bowler} (${ev.over}.${ev.ballNumber})`,
        seq: ev.seq,
        holdMs: MOTION_DURATION_MS.fourBannerHold,
      });
      setAnnouncement({
        politeness: "polite",
        text: `Four runs! ${ev.batter} off ${ev.bowler}.`,
        seq: ev.seq,
      });
      return;
    }

    if (ev.isLegal && ev.ballNumber === 6) {
      // Compute actual completed-over totals from persisted deliveries in memory.
      let overRuns = 0;
      let overWickets = 0;
      for (const b of bySeqRef.current.values()) {
        if (b.cycle === ev.cycle && b.innings === ev.innings && b.over === ev.over) {
          overRuns += ballTotalRuns(b);
          if (b.isWicket) overWickets += 1;
        }
      }
      const isMaiden = overRuns === 0;
      setBurst({
        id: nextId,
        kind: "OVER_END",
        headline: isMaiden
          ? `OVER ${ev.over} COMPLETE · MAIDEN`
          : `OVER ${ev.over} COMPLETE`,
        subline: `${overRuns} ${overRuns === 1 ? "run" : "runs"}${overWickets > 0 ? ` · ${overWickets}w` : ""} · ${ev.bowler}`,
        seq: ev.seq,
        holdMs: MOTION_DURATION_MS.overBannerHold,
        overRuns,
        overWickets,
      });
      setAnnouncement({
        politeness: "polite",
        text: isMaiden
          ? `Maiden over! Over ${ev.over} complete with 0 runs.`
          : `Over ${ev.over} complete: ${overRuns} runs${overWickets > 0 ? `, ${overWickets} wickets` : ""}.`,
        seq: ev.seq,
      });
    }
  }, []);

  useEffect(() => {
    if (!connectEnabled) return;
    let disposed = false;

    const clearRetry = () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };

    const connect = () => {
      if (disposed) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setStatus("offline");
        return;
      }

      if (wsRef.current) {
        const prev = wsRef.current;
        wsRef.current = null;
        prev.close();
      }
      if (burstFlushTimerRef.current !== null) {
        window.clearTimeout(burstFlushTimerRef.current);
        burstFlushTimerRef.current = null;
      }

      const since = Math.max(lastSeqRef.current, initialSinceRef.current);
      const isReconnect = hasConnectedOnceRef.current && lastSeqRef.current > 0;
      setStatus(isReconnect ? "reconnecting" : "connecting");
      reconnectingRef.current = isReconnect;
      missedBurstRef.current = [];

      const ws = new WebSocket(buildWsUrl(matchId, since));
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed || wsRef.current !== ws) {
          ws.close();
          return;
        }
        hasConnectedOnceRef.current = true;
        retryDelayRef.current = 600;
        setStatus("live");
        // If reconnecting with 0 missed balls, clear reconnectingRef after 1400ms (< 1 simulator tick)
        // so slow DB replays aren't cut off and later live balls aren't misclassified as missed.
        if (reconnectingRef.current) {
          if (burstFlushTimerRef.current !== null) {
            window.clearTimeout(burstFlushTimerRef.current);
          }
          burstFlushTimerRef.current = window.setTimeout(() => {
            reconnectingRef.current = false;
            flushMissedBanner();
          }, 1400);
        }
      };

      ws.onmessage = (msg) => {
        if (disposed || wsRef.current !== ws) return;
        let ev: WsEvent;
        try {
          ev = JSON.parse(String(msg.data)) as WsEvent;
        } catch {
          return;
        }

        if (ev.type === "ball") {
          if (bySeqRef.current.has(ev.seq)) {
            return; // strict seq deduplication
          }
          // Gap check: reconnect immediately with our last contiguous seq if a ball was skipped.
          if (lastSeqRef.current > 0 && ev.seq > lastSeqRef.current + 1 && !reconnectingRef.current) {
            ws.close();
            return;
          }

          const record: BallRecord = {
            matchId: ev.matchId,
            seq: ev.seq,
            cycle: ev.cycle,
            innings: ev.innings,
            over: ev.over,
            ballNumber: ev.ballNumber,
            batter: ev.batter,
            nonStriker: ev.nonStriker,
            bowler: ev.bowler,
            batterRuns: ev.batterRuns,
            extraType: ev.extraType,
            extraRuns: ev.extraRuns,
            isWicket: ev.isWicket,
            dismissalType: ev.dismissalType,
            strikerOut: ev.strikerOut,
            commentary: ev.commentary,
            commentarySource: ev.commentarySource ?? "TEMPLATE",
            timestamp: ev.timestamp,
          };

          bySeqRef.current.set(record.seq, record);
          if (record.seq > lastSeqRef.current) {
            lastSeqRef.current = record.seq;
          }

          const sorted = [...bySeqRef.current.values()].sort((a, b) => a.seq - b.seq);
          setBalls(sorted);
          setLastUpdatedAt(record.timestamp);

          if (reconnectingRef.current) {
            celebratedSeqsRef.current.add(record.seq);
            lastInningsKeyRef.current = `${record.cycle}:${record.innings}`;
            missedBurstRef.current.push(record);
            if (burstFlushTimerRef.current !== null) {
              window.clearTimeout(burstFlushTimerRef.current);
            }
            burstFlushTimerRef.current = window.setTimeout(() => {
              reconnectingRef.current = false;
              flushMissedBanner();
            }, 450);
          } else {
            setLastLiveSeq(record.seq);
            triggerFeedback(ev);
            onLiveEventRef.current?.(ev);
          }
          return;
        }

        if (ev.type === "commentary") {
          const existing = bySeqRef.current.get(ev.ballSeq);
          if (!existing) return;
          const updated: BallRecord = {
            ...existing,
            commentary: ev.content,
            commentarySource: ev.source,
          };
          bySeqRef.current.set(ev.ballSeq, updated);
          setBalls((prev) =>
            prev.map((b) => (b.seq === ev.ballSeq ? updated : b))
          );
          return;
        }

        if (ev.type === "fans") {
          setFanCount(ev.count);
          return;
        }

        if (ev.type === "chat") {
          onChatRef.current?.({
            id: ev.id,
            matchId: ev.matchId,
            userId: ev.userId,
            userName: ev.userName,
            text: ev.text,
            replyToId: ev.replyToId,
            isPinned: ev.isPinned,
            createdAt: ev.createdAt,
          });
          return;
        }

        if (ev.type === "reaction") {
          onReactionRef.current?.(ev.code, ev.counts);
          return;
        }

        if (ev.type === "poll_update") {
          onPollUpdateRef.current?.(ev.pollId, ev.voteCounts, ev.totalVotes);
          return;
        }

        if (ev.type === "chat_pin") {
          onChatPinRef.current?.(ev.messageId, ev.isPinned);
          return;
        }

        if (ev.type === "typing") {
          setTypingUsers((prev) => {
            const now = Date.now();
            const kept = prev.filter(
              (u) => u.expiresAt > now && u.userId !== ev.userId
            );
            if (!ev.isTyping) return kept;
            return [
              ...kept,
              {
                userId: ev.userId,
                userName: ev.userName,
                expiresAt: Math.max(ev.expiresAt, now + 1000),
              },
            ].slice(-6);
          });
          return;
        }

        if (ev.type === "prediction_scored") {
          onScoredRef.current?.();
        }
      };

      ws.onclose = () => {
        if (disposed || wsRef.current !== ws) return;
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          setStatus("offline");
          return;
        }
        setStatus("reconnecting");
        clearRetry();
        const delay = retryDelayRef.current;
        retryDelayRef.current = Math.min(8000, Math.round(delay * 1.5));
        retryTimerRef.current = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        // close event follows and schedules reconnect
      };
    };

    const handleOnline = () => {
      retryDelayRef.current = 400;
      clearRetry();
      connect();
    };
    const handleOffline = () => {
      clearRetry();
      setStatus("offline");
      wsRef.current?.close();
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    connect();

    return () => {
      disposed = true;
      clearRetry();
      if (burstFlushTimerRef.current !== null) {
        window.clearTimeout(burstFlushTimerRef.current);
      }
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      wsRef.current?.close();
    };
  }, [matchId, connectEnabled, flushMissedBanner, triggerFeedback]);

  // Periodically prune expired ephemeral typing indicators.
  useEffect(() => {
    if (typingUsers.length === 0) return;
    const t = window.setInterval(() => {
      const now = Date.now();
      setTypingUsers((prev) => {
        const next = prev.filter((u) => u.expiresAt > now);
        return next.length === prev.length ? prev : next;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [typingUsers.length]);

  const lastSentTypingRef = useRef<number>(0);
  const sendTyping = useCallback(
    (userName: string, isTyping: boolean, userId?: string) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const now = Date.now();
      if (isTyping && now - lastSentTypingRef.current < 1400) return;
      lastSentTypingRef.current = now;
      try {
        ws.send(
          JSON.stringify({
            type: "typing",
            userId: userId ?? "anon",
            userName: userName.slice(0, 32),
            isTyping,
          })
        );
      } catch {
        // non-fatal ephemeral frame
      }
    },
    []
  );

  const dismissCatchUp = useCallback(() => {
    setMissedQueue([]);
  }, []);

  const consumeNextCatchUp = useCallback(() => {
    let popped: BallRecord | null = null;
    setMissedQueue((prev) => {
      if (prev.length === 0) return prev;
      popped = prev[0]!;
      return prev.slice(1);
    });
    return popped;
  }, []);

  // Centrally expire active celebration banner keyed on burst.id so rapid deliveries never leak timers.
  useEffect(() => {
    if (!burst) return;
    const t = window.setTimeout(() => {
      setBurst((curr) => (curr && curr.id === burst.id ? null : curr));
    }, burst.holdMs);
    return () => window.clearTimeout(t);
  }, [burst]);

  // Clear lastLiveSeq highlight pulse cleanly after brief emphasis.
  useEffect(() => {
    if (lastLiveSeq === null) return;
    const t = window.setTimeout(() => {
      setLastLiveSeq((curr) => (curr === lastLiveSeq ? null : curr));
    }, 1500);
    return () => window.clearTimeout(t);
  }, [lastLiveSeq]);

  const clearBurst = useCallback(() => {
    setBurst(null);
  }, []);

  return {
    balls,
    fanCount,
    status,
    lastSeq: lastSeqRef.current,
    lastLiveSeq,
    lastUpdatedAt,
    missedCount: missedQueue.length,
    catchUpQueue: missedQueue,
    typingUsers,
    burst,
    announcement,
    dismissCatchUp,
    consumeNextCatchUp,
    sendTyping,
    clearBurst,
  };
}
