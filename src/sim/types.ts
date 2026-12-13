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
  /**
   * Story mode: ticks a dead fighter has lain on the floor (1 on the landing
   * tick). A dead enemy is removed once this passes 90. Stays 0 in versus.
   */
  koTicks: number;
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

  /**
   * Enemy brain memory (src/sim/ai.ts). Present only on fighters whose
   * character has an `ai` block. Written only by step(), from what the brain
   * returns. Plain JSON, part of the match state.
   */
  ai?: AiMemory;

  /**
   * Special-move feedback, stamped by the sim when a special activates and
   * read only by the renderer: ticks left on the activation burst (counts
   * down from SPECIAL_FX_TICKS, frozen during hitstop) and the move's
   * display name for the banner. Plain JSON, part of the match state.
   */
  specialFxTicks: number;
  specialFxName: string;
}

/** What an AI fighter is doing right now (also the F1 label above its head). */
export type AiPlan =
  | "idle" // nobody to fight
  | "enter" // blinking in: only walks
  | "approach" // walking to its attack spot
  | "wait" // in range, chose not to act this decision
  | "hover" // keeping its distance (no attack slot, or target is down / blinking)
  | "attack" // pressing a punch string
  | "special" // firing its special
  | "block" // holding block
  | "retreat" // backing off after a string
  | "stunned" // in hitstun or knocked down
  | "ko";

export interface AiMemory {
  plan: AiPlan;
  /** ticks left on a timed plan (block, retreat); 1 = special about to be pressed */
  planTicks: number;
  /** fighter it is going for, or null */
  targetId: number | null;
  /** slot around the target: below maxAttackersPerPlayer = may attack, above = hovers; -1 = none */
  slot: number;
  /** punches pressed so far in the current string */
  comboStep: number;
  /** standing on its spot (walks again only once the spot has moved well away) */
  settled: boolean;
  /** depth offset from its spot, used when another enemy is already standing there */
  nudge: number;
  /** a decision is due as soon as it faces its target */
  pending: boolean;
  /** the target's state at the last think, to notice the moment it starts an attack */
  seenTargetState: string;
}

export type RoundPhase = "fighting" | "roundOver";

/** Story-mode stage phase (LEVEL-1-1.md "Flow"). */
export type StagePhase = "intro" | "fight" | "advance" | "failed" | "won";

/** A player taking part in a stage: enough to respawn them on a wave restart. */
export interface StagePlayer {
  id: number;
  characterId: string;
}

/** An enemy waiting in the wave queue for a free slot. */
export interface QueuedEnemy {
  characterId: string;
  side: "left" | "right";
  depth: number;
  /** multiplies the character's max health (teacher scaling) */
  healthScale: number;
}

/**
 * Story-mode progress (LEVEL-1-1.md "Engine additions" 5). Plain JSON; the
 * stage script itself is looked up by `id` and never stored here.
 */
export interface StageState {
  id: string;
  /** wave being fought, or (in "advance") the wave the screen is scrolling to */
  waveIndex: number;
  phase: StagePhase;
  /** ticks since the current phase began (1 on its first full tick) */
  phaseTicks: number;
  /** left edge of the screen in world x; never decreases */
  scrollX: number;
  /** enemies of the current wave not spawned yet, in spawn order */
  queue: QueuedEnemy[];
  /** next enemy fighter id (starts at 1000, never reused) */
  nextEnemyId: number;
  players: StagePlayer[];
}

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
  /** present only in story mode; versus never has it */
  stage?: StageState;
}
