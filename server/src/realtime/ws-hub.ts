import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import type { WsEvent } from "@krikbuzz/shared";
import {
  toBallWsEvent,
  type MatchRepository,
} from "../services/match/match.repository.js";
import type { EventBus } from "./event-bus.js";

export interface WsHubOptions {
  heartbeatIntervalMs?: number;
  maxBufferedBytes?: number;
}

interface ClientState {
  ws: WebSocket;
  matchId: string;
  isAlive: boolean;
  replaying: boolean;
  buffer: WsEvent[];
  maxSentSeq: number;
  unsubscribe: () => void;
}

const DEFAULT_HEARTBEAT_MS = 15_000;
const DEFAULT_MAX_BUFFERED_BYTES = 1_048_576; // 1 MB backpressure limit

function parseSince(raw: string | null): number {
  if (!raw) return 0;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 0) return 0;
  return num;
}

export class WsHub {
  private readonly wss = new WebSocketServer({ noServer: true });
  private readonly clients = new Set<ClientState>();
  private readonly byMatch = new Map<string, Set<ClientState>>();
  private readonly heartbeatIntervalMs: number;
  private readonly maxBufferedBytes: number;
  private readonly onUpgradeBound: (
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer
  ) => void;
  private heartbeatTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly matchRepo: MatchRepository,
    private readonly eventBus: EventBus,
    options: WsHubOptions = {}
  ) {
    this.heartbeatIntervalMs =
      options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_MS;
    this.maxBufferedBytes =
      options.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED_BYTES;
    this.onUpgradeBound = (req, socket, head) => {
      void this.handleUpgrade(req, socket, head);
    };
  }

  attach(server: Server): void {
    server.on("upgrade", this.onUpgradeBound);
    this.heartbeatTimer = setInterval(() => {
      this.runHeartbeat();
    }, this.heartbeatIntervalMs);
    this.heartbeatTimer.unref?.();
  }

  getFanCount(matchId: string): number {
    return this.byMatch.get(matchId)?.size ?? 0;
  }

  private runHeartbeat(): void {
    for (const client of [...this.clients]) {
      if (client.ws.readyState !== WebSocket.OPEN) {
        this.cleanupClient(client);
        continue;
      }
      if (!client.isAlive) {
        client.ws.terminate();
        this.cleanupClient(client);
        continue;
      }
      if (client.ws.bufferedAmount > this.maxBufferedBytes) {
        client.ws.terminate();
        this.cleanupClient(client);
        continue;
      }
      client.isAlive = false;
      client.ws.ping();
    }
  }

  private async handleUpgrade(
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer
  ): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== "/ws") {
      return;
    }

    const matchId = url.searchParams.get("matchId")?.trim();
    const since = parseSince(url.searchParams.get("since"));

    if (!matchId) {
      socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
      socket.destroy();
      return;
    }

    const match = await this.matchRepo.getMatch(matchId);
    if (!match) {
      socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
      socket.destroy();
      return;
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      void this.handleConnection(ws, matchId, since);
    });
  }

  private safeSend(client: ClientState, event: WsEvent): boolean {
    if (client.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    if (client.ws.bufferedAmount > this.maxBufferedBytes) {
      // Drop clients that cannot keep up to protect server memory.
      client.ws.terminate();
      this.cleanupClient(client);
      return false;
    }
    if (event.type === "ball") {
      if (event.seq <= client.maxSentSeq) {
        return true;
      }
      client.maxSentSeq = event.seq;
    }
    client.ws.send(JSON.stringify(event));
    return true;
  }

  private async handleConnection(
    ws: WebSocket,
    matchId: string,
    since: number
  ): Promise<void> {
    const client: ClientState = {
      ws,
      matchId,
      isAlive: true,
      replaying: true,
      buffer: [],
      maxSentSeq: since,
      unsubscribe: () => {},
    };

    // 1. Subscribe & buffer live events BEFORE querying database to prevent missed balls.
    client.unsubscribe = this.eventBus.subscribe(matchId, (event) => {
      if (client.replaying) {
        client.buffer.push(event);
      } else {
        this.safeSend(client, event);
      }
    });

    this.clients.add(client);
    let set = this.byMatch.get(matchId);
    if (!set) {
      set = new Set();
      this.byMatch.set(matchId, set);
    }
    set.add(client);

    ws.on("pong", () => {
      client.isAlive = true;
    });
    ws.on("close", () => this.cleanupClient(client));
    ws.on("error", () => this.cleanupClient(client));

    // Broadcast updated fan count locally (or via bus if desired).
    this.broadcastLocalFans(matchId);

    try {
      // 2. Query all stored balls with seq > since, ascending.
      const missed = await this.matchRepo.getBallsSince(matchId, since);
      if (ws.readyState !== WebSocket.OPEN) {
        this.cleanupClient(client);
        return;
      }

      // 3. Replay missed balls in ascending order.
      for (const ball of missed) {
        if (!this.safeSend(client, toBallWsEvent(ball))) return;
      }

      // 4. Drain buffered live events in order, deduplicating by seq.
      const queued = client.buffer;
      client.buffer = [];
      for (const event of queued) {
        if (!this.safeSend(client, event)) return;
      }

      client.replaying = false;
      this.safeSend(client, {
        type: "fans",
        matchId,
        count: this.getFanCount(matchId),
      });
    } catch (err) {
      console.error("[ws] replay error:", err);
      ws.close(1011, "Replay failed");
      this.cleanupClient(client);
    }
  }

  private broadcastLocalFans(matchId: string): void {
    const group = this.byMatch.get(matchId);
    if (!group) return;
    const payload: WsEvent = {
      type: "fans",
      matchId,
      count: group.size,
    };
    for (const client of [...group]) {
      if (!client.replaying && client.ws.readyState === WebSocket.OPEN) {
        this.safeSend(client, payload);
      }
    }
  }

  private cleanupClient(client: ClientState): void {
    if (!this.clients.has(client)) return;
    this.clients.delete(client);
    client.unsubscribe();
    const group = this.byMatch.get(client.matchId);
    if (group) {
      group.delete(client);
      if (group.size === 0) {
        this.byMatch.delete(client.matchId);
      } else {
        this.broadcastLocalFans(client.matchId);
      }
    }
  }

  async close(server?: Server): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (server) {
      server.off("upgrade", this.onUpgradeBound);
    }
    for (const client of [...this.clients]) {
      client.ws.close(1001, "Server shutting down");
      this.cleanupClient(client);
    }
    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
  }
}
