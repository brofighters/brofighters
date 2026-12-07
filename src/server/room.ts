/**
 * One Durable Object per room code. Phase 1: the lobby (who is here, which bro
 * they picked, who is host). Uses hibernating WebSockets, so an idle lobby
 * costs no duration on the free plan; all per-player state lives in each
 * socket's attachment and survives hibernation. See ONLINE.md.
 */

import { DurableObject } from "cloudflare:workers";
import { CHARACTERS } from "../sim/index";
import {
  ERROR_TEXT,
  MAX_PLAYERS,
  parseClientMsg,
  type ErrorReason,
  type LobbyPlayer,
  type ServerMsg,
} from "../net/protocol";
import type { Env } from "./index";

/** A created room nobody joins is wiped after this long. */
const UNUSED_ROOM_MS = 10 * 60_000;

interface Attachment {
  pid: number;
  name: string;
  characterId: string;
  /** join order; the earliest connected player is host */
  joinedAt: number;
}

export class Room extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Keep-alive pings answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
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
    if (!code) {
      this.refuse(server, "notFound");
    }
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
      const taken = new Set(seated.map((p) => p.pid));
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
      return;
    }

    if (msg.t === "pick") {
      if (!me) return;
      ws.serializeAttachment({ ...me, characterId: this.validCharacter(msg.characterId) } satisfies Attachment);
      this.broadcastLobby();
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
    if (this.players().length === 0) {
      // Nobody left: wipe so the code can be reused.
      await this.ctx.storage.deleteAll();
      return;
    }
    this.broadcastLobby();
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
    const msg: ServerMsg = { t: "lobby", players: this.lobby() };
    for (const { ws } of this.seatedSockets()) this.send(ws, msg);
  }

  private send(ws: WebSocket, msg: ServerMsg): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* socket gone; close handler cleans up */
    }
  }
}
