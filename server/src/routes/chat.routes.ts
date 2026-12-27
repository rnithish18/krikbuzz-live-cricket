import { Router, type RequestHandler } from "express";
import { chatSchema } from "@krikbuzz/shared";
import type { EventBus } from "../realtime/event-bus.js";
import {
  toChatWsEvent,
  type PrismaChatRepository,
} from "../services/chat/chat.repository.js";
import type { ChatModerator } from "../services/chat/moderation.js";
import type { ChatRateLimiter } from "../services/chat/rate-limiter.js";
import type { MatchRepository } from "../services/match/match.repository.js";

function getParamId(raw: string | string[] | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function createChatRouter(
  matches: MatchRepository,
  chatRepo: PrismaChatRepository,
  rateLimiter: ChatRateLimiter,
  moderator: ChatModerator,
  eventBus: EventBus,
  requireAuth: RequestHandler
): Router {
  const router = Router();

  router.get("/:id/chat", async (req, res, next) => {
    try {
      const matchId = getParamId(req.params.id);
      if (!matchId) {
        res.status(400).json({ error: "Invalid match ID" });
        return;
      }
      const match = await matches.getMatch(matchId);
      if (!match) {
        res.status(404).json({ error: "Match not found" });
        return;
      }
      const rawLimit = Number(req.query.limit ?? 50);
      const limit = Number.isInteger(rawLimit) ? rawLimit : 50;
      const messages = await chatRepo.listRecent(matchId, limit);
      res.status(200).json({ messages });
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/chat", requireAuth, async (req, res, next) => {
    try {
      const matchId = getParamId(req.params.id);
      if (!matchId) {
        res.status(400).json({ error: "Invalid match ID" });
        return;
      }
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      const match = await matches.getMatch(matchId);
      if (!match) {
        res.status(404).json({ error: "Match not found" });
        return;
      }

      const parsed = chatSchema.parse(req.body);

      // 1. Shared rate limit: 5 messages per 10 s per user (checked before LLM call).
      const rl = await rateLimiter.consume(req.user.id);
      if (!rl.allowed) {
        res.setHeader(
          "Retry-After",
          String(Math.max(1, Math.ceil(rl.retryAfterMs / 1000)))
        );
        res.status(429).json({
          error: "Rate limit exceeded: max 5 messages per 10 seconds",
          retryAfterMs: rl.retryAfterMs,
        });
        return;
      }

      // 2. Moderation: local EN/TA/HI blocklist, then LLM with 1.5s timeout.
      const mod = await moderator.moderate(parsed.text);
      if (!mod.allowed) {
        // Never persist or broadcast abusive messages.
        res.status(422).json({
          error: "Message rejected by moderation",
          reason: mod.reason,
        });
        return;
      }

      const rawReplyToId =
        typeof (req.body as { replyToId?: unknown })?.replyToId === "string"
          ? (req.body as { replyToId: string }).replyToId.trim() || null
          : null;

      // 3. Persist accepted message, then broadcast to all instances via EventBus.
      const message = await chatRepo.saveMessage(
        matchId,
        req.user.id,
        parsed.text,
        rawReplyToId
      );
      try {
        await eventBus.publish(matchId, toChatWsEvent(message));
      } catch (err) {
        console.error(
          "[chat] publish failed (message saved in DB):",
          err instanceof Error ? err.message : err
        );
      }

      res.status(201).json({ message });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
