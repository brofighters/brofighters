/**
 * One Durable Object per room code.
 * Lobby: who is here, which bro they picked, who is host, which arena.
 * Match: runs the authoritative online fight (MatchHost) at 60 frames/s.
 *
 * Hibernating WebSockets: per-player lobby data lives in each socket's
 * attachment, so an idle lobby costs no duration. A running match keeps the
 * object awake (its frame timer) until it ends. See ONLINE.md.
 */

import { DurableObject } from "cloudflare:workers";
import { MatchHost } from "../net/matchHost";
import { CHARACTERS } from "../sim/index";
import {
  ERROR_TEXT,
  FRAME_MS,
  MAX_PLAYERS,
  MIN_PLAYERS_TO_START,
  parseClientMsg,
  type ErrorReason,
  type LobbyPlayer,
  type ServerMsg,
} from "../net/protocol";
import type { Env } from "./index";

/** A created room nobody joins is wiped after this long. */
const UNUSED_ROOM_MS = 10 * 60_000;
const DEFAULT_ARENA = "raffles-institution";
/** If the frame timer falls this far behind (object was paused), skip ahead instead of racing. */
const MAX_CATCH_UP_FRAMES = 30;

interface Attachment {
  pid: number;
  name: string;
  characterId: string;
  /** join order; the earliest connected player is host */
  joinedAt: number;
}

export class Room extends DurableObject<Env> {
  private host: MatchHost | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** wall-clock time of frame 0, shifted if the timer had to skip */
  private matchStart = 0;
  private arenaId = DEFAULT_ARENA;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Keep-alive pings answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    void ctx.blockConcurrencyWhile(async () => {
      this.arenaId = (await ctx.storage.get<string>("arena")) ?? DEFAULT_ARENA;
    });
  }

  /** Claims this room for `code`. False if the code is already in use. */
  async create(code: string): Promise<boolean> {
    if (await this.ctx.storage.get<string>("code")) return false;
    await this.ctx.storage.put({ code, createdAt: Date.now() });
    await this.ctx.storage.setAlarm(Date.now() + UNUSED_ROOM_MS);
    return true;
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected a WebSocket", { status: 426 });
    }
    const code = await this.ctx.storage.get<string>("code");
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(null);
    if (!code) this.refuse(server, "notFound");
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== "string") return;
    const msg = parseClientMsg(raw);
    if (!msg) {
      this.send(ws, { t: "error", reason: "badMessage", message: ERROR_TEXT.badMessage });
      return;
    }
    const me = this.attachmentOf(ws);

    if (msg.t === "hello") {
      if (me) return; // already seated
      const code = await this.ctx.storage.get<string>("code");
      if (!code) return this.refuse(ws, "notFound");
      const seated = this.players();
      if (seated.length >= MAX_PLAYERS) return this.refuse(ws, "full");
      const taken = new Set([...seated.map((p) => p.pid), ...(this.host?.setup.players.map((p) => p.id) ?? [])]);
      let pid = 1;
      while (taken.has(pid)) pid++;
      const lastJoin = seated.reduce((m, p) => Math.max(m, p.joinedAt), 0);
      ws.serializeAttachment({
        pid,
        name: msg.name,
        characterId: this.validCharacter(msg.characterId),
        // strictly increasing even if two join in the same millisecond
        joinedAt: Math.max(Date.now(), lastJoin + 1),
      } satisfies Attachment);
      this.send(ws, { t: "welcome", you: pid, code });
      this.broadcastLobby();
      if (this.host) this.send(ws, this.host.joinMessage()); // watch the running match
      return;
    }

    if (!me) return;

    if (msg.t === "in") {
      this.host?.input(me.pid, msg.f, msg.b);
    } else if (msg.t === "ping") {
      this.send(ws, { t: "pong", c: msg.c, n: this.host?.frame ?? 0 });
    } else if (msg.t === "pick") {
      ws.serializeAttachment({ ...me, characterId: this.validCharacter(msg.characterId) } satisfies Attachment);
      this.broadcastLobby();
    } else if (msg.t === "arena") {
      if (!this.isHost(me) || this.host) return;
      this.arenaId = msg.arenaId;
      await this.ctx.storage.put("arena", msg.arenaId);
      this.broadcastLobby();
    } else if (msg.t === "start") {
      if (!this.isHost(me) || this.host) return;
      this.startMatch();
    } else if (msg.t === "endMatch") {
      if (!this.isHost(me)) return;
      this.endMatch();
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    await this.leave(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.leave(ws);
  }

  override async alarm(): Promise<void> {
    if (this.players().length === 0) await this.ctx.storage.deleteAll();
  }

  // --- match ------------------------------------------------------------------

  private startMatch(): void {
    const players = this.players();
    if (players.length < MIN_PLAYERS_TO_START) return;
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
    const setup = {
      players: players
        .map((p) => ({ id: p.pid, name: p.name, characterId: p.characterId }))
        .sort((a, b) => a.id - b.id),
      arenaId: this.arenaId,
      seed,
    };
    this.host = new MatchHost(setup, (m) => this.broadcast(m));
    this.broadcast({ t: "match", setup, frame: 0, bits: [] });
    this.broadcastLobby();
    this.matchStart = Date.now();
    this.timer = setInterval(() => this.runFrames(), 8);
  }

  private runFrames(): void {
    const host = this.host;
    if (!host) return;
    let due = Math.floor((Date.now() - this.matchStart) / FRAME_MS);
    if (due - host.frame > MAX_CATCH_UP_FRAMES) {
      // We were paused: pretend the match started later rather than fast-forward.
      this.matchStart += (due - host.frame - 1) * FRAME_MS;
      due = host.frame + 1;
    }
    while (host.frame < due) host.advance();
  }

  private endMatch(): void {
    if (!this.host) return;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.host = null;
    this.broadcast({ t: "matchEnd" });
    this.broadcastLobby();
  }

  // --- helpers --------------------------------------------------------------

  private async leave(ws: WebSocket): Promise<void> {
    const was = this.attachmentOf(ws);
    ws.serializeAttachment(null);
    try {
      ws.close(1000, "bye");
    } catch {
      /* already closed */
    }
    if (!was) return;
    const remaining = this.players();
    if (remaining.length === 0) {
      // Nobody left: stop everything and wipe so the code can be reused.
      this.endMatch();
      await this.ctx.storage.deleteAll();
      this.arenaId = DEFAULT_ARENA;
      return;
    }
    if (this.host) {
      this.host.release(was.pid);
      // Nobody from the match is still here: end it.
      if (!remaining.some((p) => this.host!.hasPlayer(p.pid))) this.endMatch();
    }
    this.broadcastLobby();
  }

  private isHost(a: Attachment): boolean {
    const first = this.players().sort((x, y) => x.joinedAt - y.joinedAt)[0];
    return first?.pid === a.pid;
  }

  private refuse(ws: WebSocket, reason: ErrorReason): void {
    this.send(ws, { t: "error", reason, message: ERROR_TEXT[reason] });
    try {
      ws.close(4000, reason);
    } catch {
      /* already closed */
    }
  }

  private validCharacter(id: string): string {
    return CHARACTERS[id] ? id : Object.keys(CHARACTERS)[0]!;
  }

  private attachmentOf(ws: WebSocket): Attachment | null {
    return (ws.deserializeAttachment() as Attachment | null) ?? null;
  }

  private seatedSockets(): { ws: WebSocket; at: Attachment }[] {
    const out: { ws: WebSocket; at: Attachment }[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const at = this.attachmentOf(ws);
      if (at && ws.readyState === WebSocket.OPEN) out.push({ ws, at });
    }
    return out;
  }

  private players(): Attachment[] {
    return this.seatedSockets().map((s) => s.at);
  }

  private lobby(): LobbyPlayer[] {
    const seated = this.players().sort((a, b) => a.joinedAt - b.joinedAt);
    return seated
      .map((p, i) => ({ id: p.pid, name: p.name, characterId: p.characterId, host: i === 0 }))
      .sort((a, b) => a.id - b.id);
  }

  private broadcastLobby(): void {
    this.broadcast({ t: "lobby", players: this.lobby(), arenaId: this.arenaId, inMatch: this.host !== null });
  }

  private broadcast(msg: ServerMsg): void {
    const wire = JSON.stringify(msg);
    for (const { ws } of this.seatedSockets()) {
      try {
        ws.send(wire);
      } catch {
        /* socket gone; close handler cleans up */
      }
    }
  }

  private send(ws: WebSocket, msg: ServerMsg): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* socket gone; close handler cleans up */
    }
  }
}
