/**
 * Online match core shared by the room server, the browser and tests.
 * Pure: no DOM, no Cloudflare APIs. See ONLINE.md "Phase 2".
 *
 * A match is: a fixed setup (players, bros, arena, seed) + a stream of button
 * changes, each tagged with the frame it takes effect. Running advanceFrame()
 * over the same stream always gives the same match (the sim is deterministic).
 */

import {
  CHARACTERS,
  centeredVersusSpawns,
  createGameState,
  emptyInput,
  resetRound,
  step,
  type GameState,
  type InputMap,
  type InputState,
  type SpawnConfig,
} from "../sim/index";

// --- buttons <-> small integer ----------------------------------------------

const BUTTONS: (keyof InputState)[] = ["left", "right", "up", "down", "jump", "punch", "kick", "block"];

export function encodeInput(input: InputState): number {
  let bits = 0;
  BUTTONS.forEach((k, i) => {
    if (input[k]) bits |= 1 << i;
  });
  return bits;
}

export function decodeInput(bits: number): InputState {
  const input = emptyInput();
  BUTTONS.forEach((k, i) => {
    input[k] = (bits & (1 << i)) !== 0;
  });
  return input;
}

export function isInputBits(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 1 << BUTTONS.length;
}

// --- match setup ---------------------------------------------------------------

export interface MatchPlayer {
  /** seat id = fighter id in the sim */
  id: number;
  name: string;
  characterId: string;
}

export interface MatchSetup {
  players: MatchPlayer[];
  arenaId: string;
  seed: number;
}

export interface Match {
  setup: MatchSetup;
  spawns: SpawnConfig[];
  state: GameState;
  /** frames advanced since the match began (never resets; state.tick does) */
  frame: number;
}

export function createMatch(setup: MatchSetup): Match {
  const players = [...setup.players].sort((a, b) => a.id - b.id);
  const spawns = centeredVersusSpawns(players.map((p) => ({ id: p.id, characterId: p.characterId })));
  return { setup, spawns, state: createGameState(CHARACTERS, spawns, setup.seed), frame: 0 };
}

/** One frame of an online match: step the sim, then the automatic round reset. */
export function advanceFrame(match: Match, inputs: InputMap): void {
  step(match.state, inputs);
  if (match.state.phase === "roundOver" && match.state.resetTicks <= 0) {
    resetRound(match.state, match.spawns);
  }
  match.frame++;
}

/** Builds the sim input map from each player's current button bits. */
export function inputMapFrom(bits: Map<number, number>): InputMap {
  const map: InputMap = {};
  for (const [id, b] of bits) map[id] = decodeInput(b);
  return map;
}

// --- copying / sending match state --------------------------------------------

/** Everything in a GameState except the (static) character definitions. */
export interface WireState {
  tick: number;
  rng: GameState["rng"];
  fighters: GameState["fighters"];
  phase: GameState["phase"];
  winnerId: GameState["winnerId"];
  resetTicks: number;
}

export function toWire(s: GameState): WireState {
  return {
    tick: s.tick,
    rng: s.rng,
    fighters: s.fighters,
    phase: s.phase,
    winnerId: s.winnerId,
    resetTicks: s.resetTicks,
  };
}

export function fromWire(w: WireState): GameState {
  return { ...structuredClone(w), characters: CHARACTERS };
}

export function cloneState(s: GameState): GameState {
  return fromWire(toWire(s));
}

export function cloneMatch(m: Match): Match {
  return { setup: m.setup, spawns: m.spawns, state: cloneState(m.state), frame: m.frame };
}

/** Same JSON = same match state (used to spot and heal a client that drifted). */
export function stateFingerprint(s: GameState): string {
  return JSON.stringify(toWire(s));
}
