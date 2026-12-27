import * as webpushMod from "web-push";
import type { PrismaClient } from "@prisma/client";

const webpush =
  (webpushMod as unknown as { default?: typeof webpushMod }).default ?? webpushMod;

export type PushEventKind = "wicket" | "innings_end" | "match_end";

export interface PushDispatchPayload {
  kind: PushEventKind;
  matchId: string;
  cycle: number;
  innings: number;
  title: string;
  body: string;
  tag: string;
}

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  notifyWickets?: boolean;
  notifyInnings?: boolean;
  notifyMatch?: boolean;
}

export interface PushServiceOptions {
  publicKey?: string;
  privateKey?: string;
  subject?: string;
  wicketCooldownMs?: number;
  senderFn?: (
    sub: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string
  ) => Promise<unknown>;
}

const DEFAULT_WICKET_COOLDOWN_MS = 20_000;

export class PushService {
  public readonly enabled: boolean;
  public readonly publicKey: string | null;
  private readonly wicketCooldownMs: number;
  private readonly lastWicketSentAt = new Map<string, number>();
  private readonly sentOnceKeys = new Set<string>();
  private readonly senderFn: (
    sub: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string
  ) => Promise<unknown>;

  constructor(
    private readonly prisma: PrismaClient,
    options: PushServiceOptions = {}
  ) {
    const pub = options.publicKey?.trim() ?? "";
    const priv = options.privateKey?.trim() ?? "";
    const subj = options.subject?.trim() || "mailto:admin@krikbuzz.local";
    this.wicketCooldownMs = options.wicketCooldownMs ?? DEFAULT_WICKET_COOLDOWN_MS;

    if (options.senderFn) {
      this.enabled = true;
      this.publicKey = pub || "test-public-key";
      this.senderFn = options.senderFn;
    } else if (pub && priv) {
      webpush.setVapidDetails(subj, pub, priv);
      this.enabled = true;
      this.publicKey = pub;
      this.senderFn = (sub, payload) => webpush.sendNotification(sub, payload);
    } else {
      this.enabled = false;
      this.publicKey = null;
      this.senderFn = async () => undefined;
    }
  }

  async saveSubscription(input: PushSubscriptionInput, userId: string | null) {
    return this.prisma.pushSubscription.upsert({
      where: { endpoint: input.endpoint },
      create: {
        endpoint: input.endpoint,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
        userId,
        notifyWickets: input.notifyWickets ?? true,
        notifyInnings: input.notifyInnings ?? true,
        notifyMatch: input.notifyMatch ?? true,
      },
      update: {
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
        ...(userId !== null ? { userId } : {}),
        ...(input.notifyWickets !== undefined ? { notifyWickets: input.notifyWickets } : {}),
        ...(input.notifyInnings !== undefined ? { notifyInnings: input.notifyInnings } : {}),
        ...(input.notifyMatch !== undefined ? { notifyMatch: input.notifyMatch } : {}),
      },
      select: {
        id: true,
        endpoint: true,
        notifyWickets: true,
        notifyInnings: true,
        notifyMatch: true,
        createdAt: true,
      },
    });
  }

  async removeSubscription(endpoint: string): Promise<number> {
    const res = await this.prisma.pushSubscription.deleteMany({
      where: { endpoint },
    });
    return res.count;
  }

  async countSubscriptions(): Promise<number> {
    return this.prisma.pushSubscription.count();
  }

  async dispatch(event: PushDispatchPayload): Promise<{ sent: number; cleaned: number; skipped: boolean }> {
    if (!this.enabled) {
      return { sent: 0, cleaned: 0, skipped: true };
    }

    const now = Date.now();
    if (event.kind === "wicket") {
      const prev = this.lastWicketSentAt.get(event.matchId) ?? 0;
      if (now - prev < this.wicketCooldownMs) {
        return { sent: 0, cleaned: 0, skipped: true };
      }
      this.lastWicketSentAt.set(event.matchId, now);
    } else {
      const dedupKey = `${event.kind}:${event.matchId}:${event.cycle}:${event.innings}`;
      if (this.sentOnceKeys.has(dedupKey)) {
        return { sent: 0, cleaned: 0, skipped: true };
      }
      this.sentOnceKeys.add(dedupKey);
      if (this.sentOnceKeys.size > 500) {
        const oldest = this.sentOnceKeys.values().next().value;
        if (oldest) this.sentOnceKeys.delete(oldest);
      }
    }

    const where =
      event.kind === "wicket"
        ? { notifyWickets: true }
        : event.kind === "innings_end"
          ? { notifyInnings: true }
          : { notifyMatch: true };

    const subs = await this.prisma.pushSubscription.findMany({ where });
    if (subs.length === 0) return { sent: 0, cleaned: 0, skipped: false };

    const payload = JSON.stringify({
      title: event.title,
      body: event.body,
      tag: event.tag,
    });

    let sent = 0;
    let cleaned = 0;
    for (const sub of subs) {
      try {
        await this.senderFn(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          payload
        );
        sent += 1;
        await this.prisma.pushSubscription.update({
          where: { id: sub.id },
          data: { lastSentAt: new Date() },
        });
      } catch (err) {
        const statusCode = (err as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await this.prisma.pushSubscription.deleteMany({ where: { id: sub.id } });
          cleaned += 1;
        }
      }
    }
    return { sent, cleaned, skipped: false };
  }
}
