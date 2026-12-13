/**
 * Simulation constants. All units are in simulation space and per-logic-tick
 * (the sim runs at a FIXED 60 Hz — see TICK_HZ). Nothing here depends on the
 * render framerate or wall-clock time.
 */

export const TICK_HZ = 60;
export const TICK_DT = 1 / TICK_HZ; // seconds per logic tick (for reference only)

/** Arena bounds in sim units. x = left/right, depth = field near/far. */
export const ARENA = {
  xMin: 40,
  xMax: 1680,
  depthMin: 0, // far (drawn behind)
  depthMax: 200, // near (drawn in front)
};

/** Ground is height 0; positive height is "up" (a jump). */
export const GROUND_HEIGHT = 0;

/** Gravity pulls height-velocity down each tick. */
export const GRAVITY = 0.6; // Task 5: floatier jump (was 0.9)

/** Default movement (overridable per character). */
export const DEFAULT_WALK_SPEED_X = 3.0;
export const DEFAULT_WALK_SPEED_DEPTH = 2.0;
export const DEFAULT_JUMP_VELOCITY = 11.5; // same height as before, ~0.65 s in the air
export const RUN_DOUBLE_TAP_TICKS = 15; // 0.25 seconds at 60 Hz
export const DEFAULT_RUN_SPEED_X = 5.0;
export const REGULAR_JUMP_FORWARD_SPEED_X = 4.0;
export const REGULAR_JUMP_FORWARD_SPEED_DEPTH = 2.4;
export const DOUBLE_JUMP_WINDOW_TICKS = 6; // 0.1 seconds at 60 Hz
export const DOUBLE_JUMP_RECOVERY_TICKS = 18; // 0.3 seconds at 60 Hz
export const DOUBLE_JUMP_DASH_SPEED_X = 6.875; // kept from before Task 5 so the dash looks the same
export const DOUBLE_JUMP_DASH_SPEED_DEPTH = 3; // 1.25x regular diagonal jump depth speed
export const DOUBLE_JUMP_DASH_HEIGHT = 5;
export const DOUBLE_JUMP_DASH_GRAVITY = 0.36; // flatter arc so dash travels about 2x farther
/** Task 5: 1.5 -> 1.72 so the dash still covers ~141 px after the normal jump got shorter. */
export const DOUBLE_JUMP_DASH_DISTANCE_MULTIPLIER = 1.72;

/** Combat tuning. */
export const HITSTOP_TICKS = 3; // brief freeze on both fighters when a hit lands
/** Ticks a knocked-down fighter lies on the floor; counted from landing, not from the hit. */
export const KNOCKDOWN_GET_UP_TICKS = 40;
/** Ticks of invulnerability after getting up from a knockdown. */
export const GET_UP_INVULN_TICKS = 30;
/**
 * Per-tick x-speed multiplier for grounded bodies that are not under player
 * control (hitstun, knockdown, KO'd, round over). Keeps the floor slide short:
 * a body landing at 12 px/tick slides about 12 * 0.75 / 0.25 = 36 px.
 */
export const GROUND_FRICTION = 0.75;
export const HEAVY_HIT_KNOCKDOWN_DAMAGE = 50;
export const MAX_HEALTH = 500;

/** Command-buffer window: how long a discrete input token lives for combo/special matching. */
export const COMMAND_BUFFER_TICKS = 30;

/** Ticks after round end before an automatic reset. */
export const ROUND_RESET_TICKS = 180;

/**
 * MP (energy) for specials — decided by Galvin 2026-12-07. Every special costs
 * MP (its `mpCost` in the character data) and can't fire without enough.
 * Knobs are listed in BALANCING.md.
 */
export const MP_MAX = 100;
/** MP every fighter has when a round starts. */
export const MP_ROUND_START = 100;
/** Ticks per 1 MP of passive refill (12 ticks = about 5 MP per second). */
export const MP_REGEN_INTERVAL_TICKS = 12;
/** MP gained by the attacker when a normal punch (combo hit) lands unblocked. */
export const MP_GAIN_PUNCH_HIT = 3;

/**
 * Guard break — TASKS.md Task 5. Every fighter has a guard meter. A blocked
 * hit drains it by the hit's FULL damage; it refills while not blocking. The
 * hit that empties it goes through unblocked and leaves the defender stunned.
 */
export const GUARD_MAX = 40;
/** Ticks per 1 guard point of refill while not blocking (3 = 20 per second). */
export const GUARD_REGEN_INTERVAL_TICKS = 3;
/** Minimum hitstun after a guard break (45 ticks = 0.75 s). */
export const GUARD_BREAK_STUN_TICKS = 45;

/**
 * Special-move feedback. When a special activates, the sim stamps this
 * countdown plus the move's display name onto the fighter; the renderer
 * turns them into the activation ring, name banner and screen shake.
 * Pure data — the sim never reads it back, and it counts down with the
 * fighter (frozen during hitstop, so the burst reads as impact).
 */
export const SPECIAL_FX_TICKS = 45;
/** First N ticks of the FX countdown drive the screen shake (0.17 s). */
export const SPECIAL_FX_SHAKE_TICKS = 10;
