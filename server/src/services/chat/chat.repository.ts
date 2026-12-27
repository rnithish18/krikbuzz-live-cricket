import type { PrismaClient } from "@prisma/client";
import type { ChatWsEvent } from "@krikbuzz/shared";

export interface StoredChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  replyToId?: string | null;
  isPinned?: boolean;
  createdAt: string;
}

export function toChatWsEvent(msg: StoredChatMessage): ChatWsEvent {
  return {
    type: "chat",
    ...msg,
  };
}

export class PrismaChatRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async saveMessage(
    matchId: string,
    userId: string,
    text: string,
    replyToId?: string | null
  ): Promise<StoredChatMessage> {
    const row = await this.prisma.chatMessage.create({
      data: {
        matchId,
        userId,
        text,
        replyToId: replyToId ?? null,
        moderationStatus: "APPROVED",
      },
      include: { user: { select: { name: true } } },
    });
    return {
      id: row.id,
      matchId: row.matchId,
      userId: row.userId,
      userName: row.user.name,
      text: row.text,
      replyToId: row.replyToId,
      isPinned: row.isPinned,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listRecent(matchId: string, limit = 50): Promise<StoredChatMessage[]> {
    const clamped = Math.max(1, Math.min(200, limit));
    const rows = await this.prisma.chatMessage.findMany({
      where: { matchId },
      orderBy: { createdAt: "desc" },
      take: clamped,
      include: { user: { select: { name: true } } },
    });
    return rows.reverse().map((row) => ({
      id: row.id,
      matchId: row.matchId,
      userId: row.userId,
      userName: row.user.name,
      text: row.text,
      replyToId: row.replyToId,
      isPinned: row.isPinned,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}
