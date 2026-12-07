/**
 * Browser side of online play: talks to the room server over a WebSocket.
 * Never touches the simulation. Keeps a short event log for debugging,
 * readable in the console as window.__brofightersNet (see ONLINE.md).
 */

import { ClientMatch } from "./clientMatch";
import {
  ERROR_TEXT,
  type ClientMsg,
  type LobbyPlayer,
  type ServerMsg,
} from "./protocol";

export type OnlineStatus = "idle" | "creating" | "connecting" | "lobby" | "error";

export interface OnlineState {
  status: OnlineStatus;
  code: string;
  /** my seat id once welcomed, 0 before */
  you: number;
  players: LobbyPlayer[];
  /** arena the host picked */
  arenaId: string;
  /** a fight is running in this room */
  inMatch: boolean;
  /** plain-language error to show the player */
  error: string;
}

const PING_MS = 25_000;
/** During a fight we measure ping every second (sets how far ahead we run). */
const MATCH_PING_MS = 1000;
const LOG_MAX = 80;

/** GitHub Pages has no room server; online only works on the Cloudflare copy (or local wrangler dev). */
export function onlineAvailable(): boolean {
  return !location.hostname.endsWith("github.io");
}

export class OnlineClient {
  state: OnlineState = OnlineClient.fresh();
  readonly log: string[] = [];
  private ws: WebSocket | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private matchPingTimer: ReturnType<typeof setInterval> | null = null;
  /** the online fight I am in or watching, null in the lobby */
  match: ClientMatch | null = null;

  constructor() {
    (window as unknown as { __brofightersNet: OnlineClient }).__brofightersNet = this;
  }

  private static fresh(): OnlineState {
    return { status: "idle", code: "", you: 0, players: [], arenaId: "", inMatch: false, error: "" };
  }

  async createAndJoin(name: string, characterId: string): Promise<void> {
    this.reset();
    this.state.status = "creating";
    this.note("creating room");
    let code = "";
    try {
      const res = await fetch("/api/rooms", { method: "POST" });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
      code = ((await res.json()) as { code: string }).code;
    } catch (err) {
      this.note(`create failed: ${String(err)}`);
      this.fail("Could not create a room. Check your internet and try again.");
      return;
    }
    this.note(`room created ${code}`);
    this.join(code, name, characterId);
  }

  join(code: string, name: string, characterId: string): void {
    this.reset();
    this.state.status = "connecting";
    this.state.code = code;
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${proto}//${location.host}/api/rooms/${code}/ws`;
    this.note(`connecting ${url}`);
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.note("socket open, sending hello");
      this.send({ t: "hello", name, characterId });
      this.pingTimer = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send("ping"), PING_MS);
    };
    ws.onmessage = (ev) => {
      if (ev.data === "pong") return;
      let msg: ServerMsg;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMsg;
      } catch {
        this.note(`bad message: ${String(ev.data).slice(0, 80)}`);
        return;
      }
      this.handle(msg);
    };
    ws.onclose = (ev) => {
      this.note(`socket closed code=${ev.code} reason=${ev.reason}`);
      if (this.ws !== ws) return; // an old socket we already replaced
      this.stopPing();
      this.ws = null;
      if (this.state.status === "lobby") this.fail("Disconnected from the room.");
      else if (this.state.status === "connecting") this.fail("Could not reach the room. Check the code and your internet.");
    };
    ws.onerror = () => this.note("socket error");
  }

  pick(characterId: string): void {
    this.send({ t: "pick", characterId });
  }

  /** Host only: arena for the next fight. */
  setArena(arenaId: string): void {
    this.send({ t: "arena", arenaId });
  }

  /** Host only: start the fight for everyone in the room. */
  startMatch(): void {
    this.send({ t: "start" });
  }

  /** Host only: end the fight, everyone goes back to the lobby. */
  endMatch(): void {
    this.send({ t: "endMatch" });
  }

  isHost(): boolean {
    return this.state.players.some((p) => p.id === this.state.you && p.host);
  }

  leave(): void {
    this.note("leaving");
    this.reset();
  }

  /** Clears an error so the player can try again. */
  clearError(): void {
    if (this.state.status === "error") this.state = OnlineClient.fresh();
  }

  private handle(msg: ServerMsg): void {
    if (msg.t === "welcome") {
      this.note(`welcome seat=${msg.you} room=${msg.code}`);
      this.state.you = msg.you;
      this.state.code = msg.code;
      this.state.status = "lobby";
    } else if (msg.t === "lobby") {
      this.note(`lobby: ${msg.players.map((p) => `${p.id}:${p.name}`).join(", ")} arena=${msg.arenaId} inMatch=${msg.inMatch}`);
      this.state.players = msg.players;
      this.state.arenaId = msg.arenaId;
      this.state.inMatch = msg.inMatch;
    } else if (msg.t === "match") {
      this.note(`match start frame=${msg.frame} players=${msg.setup.players.map((p) => p.id).join(",")} arena=${msg.setup.arenaId}`);
      this.match = new ClientMatch(msg, this.state.you, () => performance.now(), (m) => this.send(m));
      this.startMatchPing();
    } else if (msg.t === "f") {
      this.match?.onConfirmed(msg.n, msg.c);
    } else if (msg.t === "sync") {
      if (this.match?.onSync(msg.n, msg.s)) this.note(`healed drift at frame ${msg.n}`);
    } else if (msg.t === "pong") {
      this.match?.onPong(msg.c);
    } else if (msg.t === "matchEnd") {
      const st = this.match?.stats;
      this.note(`match end; sent=${st?.inputsSent} heals=${st?.heals} syncChecks=${st?.syncChecks}`);
      this.match = null;
      this.stopMatchPing();
    } else if (msg.t === "error") {
      this.note(`server error ${msg.reason}`);
      this.fail(ERROR_TEXT[msg.reason] ?? msg.message);
    }
  }

  /** Raw send, used by the match for button changes. */
  send(msg: ClientMsg): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private fail(error: string): void {
    const ws = this.ws;
    this.ws = null;
    this.match = null;
    this.stopPing();
    ws?.close();
    this.state = { ...OnlineClient.fresh(), status: "error", error };
  }

  private reset(): void {
    const ws = this.ws;
    this.ws = null;
    this.match = null;
    this.stopPing();
    ws?.close(1000, "leave");
    this.state = OnlineClient.fresh();
  }

  private stopPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    this.stopMatchPing();
  }

  private startMatchPing(): void {
    this.stopMatchPing();
    const ping = () => this.send({ t: "ping", c: performance.now() });
    ping();
    this.matchPingTimer = setInterval(ping, MATCH_PING_MS);
  }

  private stopMatchPing(): void {
    if (this.matchPingTimer) clearInterval(this.matchPingTimer);
    this.matchPingTimer = null;
  }

  private note(text: string): void {
    const line = `${new Date().toISOString().slice(11, 23)} ${text}`;
    this.log.push(line);
    if (this.log.length > LOG_MAX) this.log.shift();
    console.debug("[net]", text);
  }
}
