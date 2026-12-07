/**
 * Online message format, shared by the browser client and the Cloudflare room
 * server. Pure data + validation: no DOM, no Cloudflare APIs. See ONLINE.md.
 */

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

export type ClientMsg =
  | { t: "hello"; name: string; characterId: string }
  | { t: "pick"; characterId: string };

export type ErrorReason = "full" | "notFound" | "badMessage";

export type ServerMsg =
  | { t: "welcome"; you: number; code: string }
  | { t: "lobby"; players: LobbyPlayer[] }
  | { t: "error"; reason: ErrorReason; message: string };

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
  return null;
}
