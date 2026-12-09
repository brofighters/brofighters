/**
 * Core simulation state types. This module is pure data — no DOM, no rendering,
 * no wall-clock. The whole world advances via step(state, inputs).
 */

import type { CharacterDef } from "./characters/types";
import type { BufferedCommand, InputState } from "./input";
import type { RngState } from "./prng";

/** Facing: +1 faces right (forward = +x), -1 faces left. */
export type Facing = 1 | -1;
export type AirAction = "none" | "regularJump" | "forwardDash";

export interface Fighter {
  id: number;
  characterId: string;

  /** 2.5D position. x = left/right, depth = field near(+)/far(-), height = jump. */
  x: number;
  depth: number;
  height: number;

  /** velocities per tick */
  vx: number;
  vdepth: number;
  vheight: number;

  facing: Facing;

  health: number;
  /** health this fighter started with (character maxHealth x spawn healthScale) */
  maxHealth: number;
  alive: boolean;
  /**
   * Side this fighter is on. -1 = no team (versus: everyone hits everyone).
   * Fighters on the same team >= 0 can't hit each other (story mode:
   * players 0, enemies 1).
   */
  team: number;

  /** energy spent by specials; 0..MP_MAX */
  mp: number;
  /** ticks counted toward the next 1 MP of passive refill */
  mpRegenTicks: number;

  /** guard meter, 0..GUARD_MAX; blocked hits drain it, emptying it breaks guard */
  guard: number;
  /** ticks counted toward the next 1 guard point of refill */
  guardRegenTicks: number;

  /** current state name (key into CharacterDef.states) */
  state: string;
  /** index into the current state's frames array */
  frameIndex: number;
  /** ticks remaining on the current frame */
  frameTicks: number;
  /** ticks of hitstop freeze remaining (animation + physics paused) */
  hitstop: number;
  /** ticks of hitstun remaining (in "hit" state) */
  hitstun: number;
  /** ticks a knocked-down fighter still lies on the floor (counts down only once grounded) */
  getUpTicks: number;
  /** ticks of post-get-up invulnerability remaining; resolveHits skips this fighter as a victim */
  invulnTicks: number;
  /** ticks after landing where jump triggers a short dash hop */
  landingJumpTicks: number;
  /** ticks after landing from a forward dash where control is locked */
  dashRecoveryTicks: number;
  /** whether the fighter was grounded at the end of the previous tick */
  wasGrounded: boolean;
  /** used to decide whether landing opens dash or recovery rules */
  airAction: AirAction;
  /** remaining forward x distance for a capped dash-jump */
  dashDistanceRemaining: number;
  /** recent directional taps used for double-tap run detection */
  lastLeftTapTick: number;
  lastRightTapTick: number;
  /** -1/1 while a double-tap run is being held, 0 otherwise */
  runDirection: number;

  /** which combo chain key is active ("punch"/"kick") and how far along */
  comboKey: string | null;
  comboIndex: number;
  /**
   * Ids of every fighter this swing has already hit. A swing hits everyone
   * its hitbox touches, each victim at most once (CLAUDE.md crowd-hit rule).
   * Emptied whenever a new swing starts.
   */
  hitVictimIds: number[];
  /** true once this swing has earned its normal-punch MP (once per swing) */
  swingEarnedMp: boolean;

  /** recent discrete inputs for combo/special matching */
  commandBuffer: BufferedCommand[];
  /** previous tick's raw input, for rising-edge detection */
  prevInput: InputState;
}

export type RoundPhase = "fighting" | "roundOver";

export interface GameState {
  tick: number;
  rng: RngState;
  fighters: Fighter[];
  /** character definitions, keyed by id, available to step() */
  characters: Record<string, CharacterDef>;
  phase: RoundPhase;
  /** id of the winning fighter when phase === "roundOver", else null */
  winnerId: number | null;
  /** countdown to auto-reset after a round ends */
  resetTicks: number;
}
