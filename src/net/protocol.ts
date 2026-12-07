/**
 * Online message format, shared by the browser client and the Cloudflare room
 * server. Pure data + validation: no DOM, no Cloudflare APIs. See ONLINE.md.
 */

import { isInputBits, type MatchSetup, type WireState } from "./netplay";

export const MAX_PLAYERS = 8;

/** Room codes: 4 capital letters, minus look-alikes I, L, O. */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ";
export const CODE_LENGTH = 4;
export const CODE_PATTERN = /^[ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/;

export const NAME_MAX = 12;

export interface LobbyPlayer {
  /** seat number 1..MAX_PLAYERS, unique within the room while connected */
  id: number;
  name: string;
  characterId: string;
  host: boolean;
}

/** A host can start a fight once this many players are in the room. */
export const MIN_PLAYERS_TO_START = 2;

/** Online match frames per second (same as the sim's fixed tick). */
export const FRAME_HZ = 60;
export const FRAME_MS = 1000 / FRAME_HZ;
/** Server sends confirmed button changes every this many frames. */
export const CONFIRM_EVERY = 2;
/** Server sends the full match state every this many frames (2 s) so clients can heal. */
export const SYNC_EVERY = 120;
/** Inputs tagged further ahead than this are pulled back (clock way off). */
export const MAX_INPUT_LEAD = 120;

/** [frame, playerId, buttonBits]: from `frame` on, that player holds these buttons. */
export type InputChange = [number, number, number];

export type ClientMsg =
  | { t: "hello"; name: string; characterId: string }
  | { t: "pick"; characterId: string }
  | { t: "arena"; arenaId: string }
  | { t: "start" }
  | { t: "endMatch" }
  | { t: "in"; f: number; b: number }
  | { t: "ping"; c: number };

export type ErrorReason = "full" | "notFound" | "badMessage";

export type ServerMsg =
  | { t: "welcome"; you: number; code: string }
  | { t: "lobby"; players: LobbyPlayer[]; arenaId: string; inMatch: boolean }
  | { t: "error"; reason: ErrorReason; message: string }
  /** A match began (frame 0) or is running (late joiner gets its current state). */
  | { t: "match"; setup: MatchSetup; frame: number; state?: WireState; bits: [number, number][] }
  /** All frames before `n` are confirmed; `c` are the button changes among them. */
  | { t: "f"; n: number; c: InputChange[] }
  /** Full match state after frame `n` (for healing a drifted client). */
  | { t: "sync"; n: number; s: WireState }
  | { t: "pong"; c: number; n: number }
  | { t: "matchEnd" };

export const ERROR_TEXT: Record<ErrorReason, string> = {
  full: `Room is full (max ${MAX_PLAYERS} players).`,
  notFound: "Room not found. Check the code.",
  badMessage: "Something went wrong talking to the room.",
};

/** Upper-cases and strips anything that cannot be in a room code. */
export function normalizeCode(raw: string): string {
  return raw
    .toUpperCase()
    .split("")
    .filter((c) => CODE_ALPHABET.includes(c))
    .join("")
    .slice(0, CODE_LENGTH);
}

/** Letters, digits, spaces and a few symbols; trimmed; max NAME_MAX. Empty -> "Bro". */
export function cleanName(raw: unknown): string {
  if (typeof raw !== "string") return "Bro";
  const cleaned = raw
    .replace(/[^A-Za-z0-9 _\-.!]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NAME_MAX)
    .trim();
  return cleaned || "Bro";
}

export function isCharacterIdShape(raw: unknown): raw is string {
  return typeof raw === "string" && /^[a-z0-9-]{1,40}$/.test(raw);
}

/** Parses a client message; returns null if it is not one we understand. */
export function parseClientMsg(raw: string): ClientMsg | null {
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!m || typeof m !== "object") return null;
  const o = m as Record<string, unknown>;
  if (o.t === "hello" && isCharacterIdShape(o.characterId)) {
    return { t: "hello", name: cleanName(o.name), characterId: o.characterId };
  }
  if (o.t === "pick" && isCharacterIdShape(o.characterId)) {
    return { t: "pick", characterId: o.characterId };
  }
  if (o.t === "arena" && isCharacterIdShape(o.arenaId)) return { t: "arena", arenaId: o.arenaId };
  if (o.t === "start") return { t: "start" };
  if (o.t === "endMatch") return { t: "endMatch" };
  if (o.t === "in" && isFrame(o.f) && isInputBits(o.b)) return { t: "in", f: o.f, b: o.b };
  if (o.t === "ping" && typeof o.c === "number" && Number.isFinite(o.c)) return { t: "ping", c: o.c };
  return null;
}

function isFrame(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 2 ** 31;
}
