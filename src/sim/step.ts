/**
 * The deterministic simulation core.
 *
 * step(state, inputs) advances the entire world by ONE fixed logic tick (60 Hz).
 * Given the same starting state and the same input map it always produces the
 * same result: no Math.random (use state.rng), no Date/performance, no DOM.
 *
 * It models N fighters (never P1/P2) in 2.5D (x, depth, height).
 */

import {
  ARENA,
  COMMAND_BUFFER_TICKS,
  DEFAULT_RUN_SPEED_X,
  DOUBLE_JUMP_DASH_DISTANCE_MULTIPLIER,
  DOUBLE_JUMP_DASH_GRAVITY,
  DOUBLE_JUMP_DASH_HEIGHT,
  DOUBLE_JUMP_DASH_SPEED_DEPTH,
  DOUBLE_JUMP_DASH_SPEED_X,
  DOUBLE_JUMP_RECOVERY_TICKS,
  DOUBLE_JUMP_WINDOW_TICKS,
  DEFAULT_JUMP_VELOCITY,
  DEFAULT_WALK_SPEED_DEPTH,
  DEFAULT_WALK_SPEED_X,
  GET_UP_INVULN_TICKS,
  GRAVITY,
  GUARD_BREAK_STUN_TICKS,
  GUARD_MAX,
  GUARD_REGEN_INTERVAL_TICKS,
  GROUND_FRICTION,
  GROUND_HEIGHT,
  HEAVY_HIT_KNOCKDOWN_DAMAGE,
  HITSTOP_TICKS,
  KNOCKDOWN_GET_UP_TICKS,
  MP_GAIN_PUNCH_HIT,
  MP_MAX,
  MP_REGEN_INTERVAL_TICKS,
  REGULAR_JUMP_FORWARD_SPEED_DEPTH,
  REGULAR_JUMP_FORWARD_SPEED_X,
  RUN_DOUBLE_TAP_TICKS,
  ROUND_RESET_TICKS,
} from "./constants";
import { think } from "./ai";
import type { Box, CharacterDef, CounterDef, Frame, HitBox } from "./characters/types";
import {
  emptyInput,
  type BufferedCommand,
  type CommandToken,
  type InputMap,
  type InputState,
} from "./input";
import { applyScreenWalls, updateStage } from "./stage";
import type { Facing, Fighter, GameState } from "./types";

export function step(state: GameState, inputs: InputMap): GameState {
  state.tick++;

  if (state.phase === "roundOver") {
    if (state.resetTicks > 0) state.resetTicks--;
    // Let bodies settle and animations play out (the loser finishes falling,
    // the winner keeps idling), but accept no further combat input.
    for (const f of state.fighters) {
      advanceAnimation(f, state.characters[f.characterId]);
      settlePhysics(state, f);
    }
    return state;
  }

  // 1. Per-fighter logic (input -> state machine -> physics).
  // A fighter with no input-map entry presses nothing, unless its character
  // is AI-controlled: then the enemy brain supplies this tick's buttons. This
  // is the brain's ONLY call site. The brain is pure; its memory and the RNG
  // seed it used are stored here, so later brains this tick see them. An
  // explicit input-map entry always wins over the brain (tests script enemies).
  for (const f of state.fighters) {
    let input = inputs[f.id];
    if (!input) {
      if (state.characters[f.characterId]?.ai) {
        const thought = think(state, f);
        f.ai = thought.memory;
        state.rng.seed = thought.rngSeed;
        input = thought.input;
      } else {
        input = emptyInput();
      }
    }
    regenMp(f);
    regenGuard(f);
    updateFighter(state, f, input);
  }

  // Story mode: living players can't leave the screen.
  if (state.stage) applyScreenWalls(state);

  // 2. Collision / hit resolution (after everyone has moved this tick).
  resolveHits(state);

  // 3. Round flow (versus) or stage flow (story mode: waves, scrolling,
  // fail / win; the versus round never ends here).
  if (state.stage) updateStage(state);
  else updateRoundFlow(state);

  return state;
}

// ---------------------------------------------------------------------------
// Per-fighter update
// ---------------------------------------------------------------------------

function updateFighter(state: GameState, f: Fighter, input: InputState): void {
  // Hitstop freezes a fighter completely (animation + physics) for a few ticks.
  // prevInput is deliberately NOT updated here: a button pressed during the
  // freeze still registers as a rising edge on the first unfrozen tick, so
  // combo presses aren't eaten.
  if (f.hitstop > 0) {
    f.hitstop--;
    return;
  }
  f.stateTicks += 1;

  const char = state.characters[f.characterId];

  if (f.invulnTicks > 0) f.invulnTicks--;

  // No auto-facing: facing only changes from the player's own left/right input
  // (handleFreeControl / jump starts). "forward" means the way you face.
  pushCommands(f, input, state.tick);
  pruneBuffer(f, state.tick);

  const grounded = f.height <= GROUND_HEIGHT + 1e-6 && f.vheight <= 0;
  if (grounded && f.landingJumpTicks > 0) f.landingJumpTicks--;

  // Reaction states first (hitstun / knockdown ignore input).
  if (f.state === "hit") {
    f.hitstun--;
    if (f.hitstun <= 0 && grounded) enterState(f, char, "idle");
  } else if (f.state === "knockdown") {
    // The get-up countdown only runs while the body lies on the floor, so air
    // time after the hit doesn't eat into it.
    if (f.alive && grounded) {
      f.getUpTicks--;
      if (f.getUpTicks <= 0) {
        enterState(f, char, "idle");
        f.invulnTicks = GET_UP_INVULN_TICKS;
      }
    }
  } else if (f.dashRecoveryTicks > 0) {
    f.dashRecoveryTicks--;
    f.vx = 0;
    f.vdepth = 0;
    f.runDirection = 0;
    enterState(f, char, "idle", true);
  } else {
    const def = char.states[f.state];
    if (f.state === "doubleJumpDash") {
      handleDoubleJumpDash(f, char, input);
    } else if (def.control === "free") {
      handleFreeControl(f, char, input, grounded, state.tick);
    } else {
      // Locked (attack) — allow combo cancels only.
      handleAttackCancels(f, char, input);
    }
  }

  advanceAnimation(f, char);
  applyStateHeal(f, char);
  applyPhysics(state, f, grounded);

  f.prevInput = input;
}

/** Idle / walk / jump / block: full player control. */
function handleFreeControl(
  f: Fighter,
  char: CharacterDef,
  input: InputState,
  grounded: boolean,
  tick: number,
): void {
  updateRunIntent(f, input, tick);

  // Specials are checked first: their sequences (e.g. block+back+jump) include
  // buttons that would otherwise trigger jump/attack.
  if (grounded && tryStartSpecial(f, char)) return;

  // Attacks (grounded only — there is no air punch; the button is ignored in
  // the air). Kick removed for now — punch + the 3-hit combo + the specials.
  if (grounded && edge(f.prevInput, input, "punch")) {
    startCombo(f, char, "punch", "punch1");
    return;
  }

  // Jump.
  if (grounded && edge(f.prevInput, input, "jump") && char.states.jump) {
    if (f.landingJumpTicks > 0 && char.states.doubleJumpDash) {
      startDoubleJumpDash(f, char, input);
    } else {
      startRegularJump(f, char, input);
    }
    return;
  }

  // Blocking (grounded only; locks out movement while held).
  if (grounded && input.block && char.states.block) {
    enterState(f, char, "block", true);
  } else if (f.state === "block" && !input.block) {
    enterState(f, char, "idle");
  }

  // Movement (world-space). Facing follows the last left/right pressed and is
  // frozen while blocking.
  const blocking = f.state === "block";
  const running = grounded && f.runDirection !== 0 && inputForDirection(input, f.runDirection);
  const baseSpeedX = running
    ? char.runSpeedX ?? DEFAULT_RUN_SPEED_X
    : char.walkSpeedX ?? DEFAULT_WALK_SPEED_X;
  const speedX = baseSpeedX * (grounded ? 1 : 0.7);
  const speedZ = char.walkSpeedDepth ?? DEFAULT_WALK_SPEED_DEPTH;

  let mvx = 0;
  let mvz = 0;
  if (!blocking) {
    if (input.left) mvx -= 1;
    if (input.right) mvx += 1;
    if (input.left !== input.right) f.facing = input.left ? -1 : 1;
    if (grounded) {
      if (input.up) mvz -= 1; // up the field = further away (depth decreases)
      if (input.down) mvz += 1;
    }
  }

  f.vx = mvx * speedX;
  if (grounded) f.vdepth = mvz * speedZ;

  // Pick locomotion animation while grounded & not in a special transition.
  if (grounded && (f.state === "idle" || f.state === "walk" || f.state === "run")) {
    const moving = mvx !== 0 || mvz !== 0;
    const next = moving ? (running && mvx !== 0 && char.states.run ? "run" : "walk") : "idle";
    enterState(f, char, next, true);
  }
}

function updateRunIntent(f: Fighter, input: InputState, tick: number): void {
  if (edge(f.prevInput, input, "left")) {
    if (tick - f.lastLeftTapTick <= RUN_DOUBLE_TAP_TICKS) f.runDirection = -1;
    f.lastLeftTapTick = tick;
  }
  if (edge(f.prevInput, input, "right")) {
    if (tick - f.lastRightTapTick <= RUN_DOUBLE_TAP_TICKS) f.runDirection = 1;
    f.lastRightTapTick = tick;
  }

  if (f.runDirection !== 0 && !inputForDirection(input, f.runDirection)) {
    f.runDirection = 0;
  }
}

function inputForDirection(input: InputState, dir: number): boolean {
  return dir < 0 ? input.left && !input.right : input.right && !input.left;
}

function startRegularJump(f: Fighter, char: CharacterDef, input: InputState): void {
  const xDir = input.left === input.right ? 0 : input.left ? -1 : 1;
  let zDir = 0;
  if (input.up !== input.down) zDir = input.up ? -1 : 1;

  if (xDir !== 0) f.facing = xDir as Facing;
  f.vx = xDir * (char.regularJumpForwardSpeedX ?? REGULAR_JUMP_FORWARD_SPEED_X);
  f.vdepth = zDir * (char.regularJumpForwardSpeedDepth ?? REGULAR_JUMP_FORWARD_SPEED_DEPTH);
  f.vheight = char.jumpVelocity ?? DEFAULT_JUMP_VELOCITY;
  f.airAction = "regularJump";
  f.runDirection = 0;
  enterState(f, char, "jump");
}

/** During an attack, allow cancelling into the next combo hit within a window. */
function handleAttackCancels(f: Fighter, char: CharacterDef, input: InputState): void {
  const frame = currentFrame(f, char);
  if (!frame.cancelInto || frame.cancelInto.length === 0) return;
  if (!f.comboKey) return;

  const chain = char.combos?.[f.comboKey];
  if (!chain) return;
  const nextState = chain[f.comboIndex + 1];
  if (!nextState || !frame.cancelInto.includes(nextState)) return;

  // The same button that started the chain advances it.
  if (edge(f.prevInput, input, f.comboKey as keyof InputState)) {
    f.comboIndex++;
    resetSwing(f);
    stopMomentum(f);
    enterState(f, char, nextState);
  }
}

/** A new swing starts: it may hit everyone again and earn MP again. */
function resetSwing(f: Fighter): void {
  f.hitVictimIds = [];
  f.swingEarnedMp = false;
}

function startCombo(f: Fighter, char: CharacterDef, key: string, firstState: string): void {
  if (!char.states[firstState]) return;
  f.comboKey = key;
  f.comboIndex = 0;
  resetSwing(f);
  stopMomentum(f);
  enterState(f, char, firstState);
}

/**
 * Ground attacks and specials start from a standstill: walking/running speed
 * must not carry into the swing. Called BEFORE enterState so a move's own
 * authored first-frame impulse (special lunges) still applies on top.
 */
function stopMomentum(f: Fighter): void {
  f.vx = 0;
  f.vdepth = 0;
  f.runDirection = 0;
}

function startDoubleJumpDash(f: Fighter, char: CharacterDef, input: InputState): void {
  const xDir = input.left === input.right ? f.facing : input.left ? -1 : 1;
  let zDir = 0;
  if (input.up !== input.down) zDir = input.up ? -1 : 1;

  f.facing = xDir as Facing;
  f.vx = xDir * (char.doubleJumpDashSpeedX ?? DOUBLE_JUMP_DASH_SPEED_X);
  f.vdepth = zDir * (char.doubleJumpDashSpeedDepth ?? DOUBLE_JUMP_DASH_SPEED_DEPTH);
  f.vheight = char.doubleJumpDashHeight ?? DOUBLE_JUMP_DASH_HEIGHT;
  f.landingJumpTicks = 0;
  f.airAction = "forwardDash";
  f.dashDistanceRemaining =
    estimateRegularForwardJumpDistance(char) *
    (char.doubleJumpDashDistanceMultiplier ?? DOUBLE_JUMP_DASH_DISTANCE_MULTIPLIER);
  f.runDirection = 0;
  f.comboKey = null;
  f.comboIndex = 0;
  resetSwing(f);
  enterState(f, char, "doubleJumpDash");
}

function handleDoubleJumpDash(f: Fighter, char: CharacterDef, input: InputState): void {
  if (edge(f.prevInput, input, "punch") && char.states.doubleJumpAttack) {
    resetSwing(f);
    enterState(f, char, "doubleJumpAttack");
  }
}

// ---------------------------------------------------------------------------
// Specials & command buffer
// ---------------------------------------------------------------------------

/**
 * Fire the first special whose input matches and that the fighter can afford.
 * The cost is paid on the tick the move starts. A matching input with too
 * little MP is consumed (so it can't fire late once MP refills) and returns
 * false: the final button then falls through to the normal punch / jump.
 */
function tryStartSpecial(f: Fighter, char: CharacterDef): boolean {
  let matchedUnaffordable = false;
  for (const sp of char.specials) {
    if (!matchSequence(f.commandBuffer, sp.inputSequence as CommandToken[], sp.windowTicks)) {
      continue;
    }
    if (f.mp < sp.mpCost) {
      matchedUnaffordable = true;
      continue;
    }
    f.mp -= sp.mpCost;
    f.commandBuffer = []; // consume so it can't re-fire
    f.comboKey = null;
    f.comboIndex = 0;
    resetSwing(f);
    stopMomentum(f);
    enterState(f, char, sp.state);
    return true;
  }
  if (matchedUnaffordable) f.commandBuffer = [];
  return false;
}

/** Passive MP refill: +1 every MP_REGEN_INTERVAL_TICKS while below max. */
function regenMp(f: Fighter): void {
  if (!f.alive || f.mp >= MP_MAX) {
    f.mpRegenTicks = 0;
    return;
  }
  f.mpRegenTicks++;
  if (f.mpRegenTicks >= MP_REGEN_INTERVAL_TICKS) {
    f.mpRegenTicks = 0;
    f.mp = Math.min(MP_MAX, f.mp + 1);
  }
}

/** Guard refill: +1 every GUARD_REGEN_INTERVAL_TICKS while not blocking. */
function regenGuard(f: Fighter): void {
  if (!f.alive || f.state === "block" || f.guard >= GUARD_MAX) {
    f.guardRegenTicks = 0;
    return;
  }
  f.guardRegenTicks++;
  if (f.guardRegenTicks >= GUARD_REGEN_INTERVAL_TICKS) {
    f.guardRegenTicks = 0;
    f.guard = Math.min(GUARD_MAX, f.guard + 1);
  }
}

/**
 * Strict match (SPECIALS.md, decided 2026-12-07): the sequence must be the
 * LAST taps in the buffer, in exact order, with nothing tapped in between or
 * after, and the first to last tap must fit inside the tick window. Taps, not
 * holds: no button has to be held down. So block, up, up, attack does NOT
 * match block+up+attack.
 */
function matchSequence(
  buffer: BufferedCommand[],
  seq: CommandToken[],
  windowTicks: number,
): boolean {
  if (seq.length === 0 || buffer.length < seq.length) return false;
  const start = buffer.length - seq.length;
  for (let i = 0; i < seq.length; i++) {
    if (buffer[start + i].token !== seq[i]) return false;
  }
  return buffer[buffer.length - 1].tick - buffer[start].tick <= windowTicks;
}

/**
 * Translate this tick's rising edges into facing-relative command tokens.
 * Same-tick presses are pushed in the special format's order (block, then
 * direction, then jump/attack) so pressing two together still matches.
 */
function pushCommands(f: Fighter, input: InputState, tick: number): void {
  const add = (token: CommandToken) => f.commandBuffer.push({ token, tick });

  if (edge(f.prevInput, input, "block")) add("block");
  if (edge(f.prevInput, input, "left")) add(f.facing === 1 ? "back" : "forward");
  if (edge(f.prevInput, input, "right")) add(f.facing === 1 ? "forward" : "back");
  if (edge(f.prevInput, input, "up")) add("up");
  if (edge(f.prevInput, input, "down")) add("down");
  if (edge(f.prevInput, input, "jump")) add("jump");
  if (edge(f.prevInput, input, "punch")) add("punch");
  // No "kick" token: kicks are not in the game (3-button LF2 rule) and no
  // special uses one. Keyboard and touch Attack set punch AND kick, so a kick
  // token landed right after "punch" and broke strict-order matching for
  // every special ending in Attack (bug found 2026-12-08).
}

function pruneBuffer(f: Fighter, tick: number): void {
  const cutoff = tick - COMMAND_BUFFER_TICKS;
  let i = 0;
  while (i < f.commandBuffer.length && f.commandBuffer[i].tick < cutoff) i++;
  if (i > 0) f.commandBuffer.splice(0, i);
}

function edge(prev: InputState, cur: InputState, key: keyof InputState): boolean {
  return cur[key] && !prev[key];
}

// ---------------------------------------------------------------------------
// Animation & state transitions
// ---------------------------------------------------------------------------

function enterState(
  f: Fighter,
  char: CharacterDef,
  name: string,
  keepIfSame = false,
): void {
  if (keepIfSame && f.state === name) return;
  if (!char.states[name]) return;
  f.state = name;
  f.frameIndex = 0;
  f.stateTicks = 0;
  f.counterConsumed = false;
  f.healApplied = false;
  const frame = char.frames.find((fr) => fr.id === char.states[name].frames[0]);
  f.frameTicks = frame ? frame.durationTicks : 1;
  if (frame?.impulse) applyImpulse(f, frame);
}

function advanceAnimation(f: Fighter, char: CharacterDef): void {
  const def = char.states[f.state];
  if (!def) return;
  f.frameTicks--;
  if (f.frameTicks > 0) return;

  if (f.frameIndex < def.frames.length - 1) {
    f.frameIndex++;
    const frame = currentFrame(f, char);
    f.frameTicks = frame.durationTicks;
    if (frame.impulse) applyImpulse(f, frame);
    return;
  }

  // Animation finished.
  if (def.loop) {
    f.frameIndex = 0;
    f.frameTicks = currentFrame(f, char).durationTicks;
  } else if (def.next && char.states[def.next]) {
    enterState(f, char, def.next);
  } else {
    // One-shot with no follow-up: hold the final frame (knockdown lying on the
    // ground, jump falling) until other logic changes state.
    f.frameTicks = currentFrame(f, char).durationTicks;
  }
}

function currentFrame(f: Fighter, char: CharacterDef): Frame {
  const def = char.states[f.state];
  const id = def.frames[Math.min(f.frameIndex, def.frames.length - 1)];
  return char.frames.find((fr) => fr.id === id) ?? char.frames[0];
}

function applyImpulse(f: Fighter, frame: Frame): void {
  if (!frame.impulse) return;
  if (frame.impulse.x != null) f.vx += f.facing * frame.impulse.x;
  if (frame.impulse.h != null) f.vheight += frame.impulse.h;
  if (frame.impulse.z != null) f.vdepth += frame.impulse.z;
}

// ---------------------------------------------------------------------------
// Physics
// ---------------------------------------------------------------------------

function applyPhysics(state: GameState, f: Fighter, grounded: boolean): void {
  // Gravity (airborne).
  if (!grounded || f.vheight > 0) {
    const char = state.characters[f.characterId];
    const gravity =
      f.airAction === "forwardDash"
        ? char.doubleJumpDashGravity ?? DOUBLE_JUMP_DASH_GRAVITY
        : GRAVITY;
    f.vheight -= gravity;
  }

  let moveX = f.vx;
  if (f.airAction === "forwardDash" && f.dashDistanceRemaining > 0) {
    const capped = Math.min(Math.abs(moveX), f.dashDistanceRemaining);
    moveX = Math.sign(moveX) * capped;
    f.dashDistanceRemaining -= capped;
    if (f.dashDistanceRemaining <= 1e-6) {
      f.dashDistanceRemaining = 0;
      f.vx = 0;
    }
  }

  f.x += moveX;
  f.depth += f.vdepth;
  f.height += f.vheight;

  // Ground collision.
  let landed = false;
  if (f.height <= GROUND_HEIGHT) {
    landed = !f.wasGrounded && f.vheight <= 0;
    f.height = GROUND_HEIGHT;
    if (f.vheight < 0) f.vheight = 0;
    // Landing from a jump returns to idle (unless mid-reaction / attack on ground).
    if (
      f.state === "jump" ||
      f.state === "doubleJumpDash" ||
      f.state === "doubleJumpAttack"
    ) {
      enterState(f, state.characters[f.characterId], "idle");
    }
    if (landed) {
      if (f.airAction === "regularJump") {
        f.landingJumpTicks = DOUBLE_JUMP_WINDOW_TICKS;
      } else if (f.airAction === "forwardDash") {
        f.dashRecoveryTicks = DOUBLE_JUMP_RECOVERY_TICKS;
        f.landingJumpTicks = 0;
        f.dashDistanceRemaining = 0;
        f.runDirection = 0;
      }
      f.airAction = "none";
    }
  }

  // Friction in depth so taps don't slide forever (x is set directly each tick).
  if (grounded) f.vdepth *= 0.6;
  if (Math.abs(f.vdepth) < 0.01) f.vdepth = 0;

  // Ground friction in x for bodies the player isn't steering: hitstun,
  // knockdown, KO'd, and everyone once the round is over. Attack states are
  // deliberately excluded — special lunges rely on their authored impulse.
  const onGround = f.height <= GROUND_HEIGHT + 1e-6 && f.vheight <= 0;
  if (
    onGround &&
    (f.state === "hit" || f.state === "knockdown" || !f.alive || state.phase === "roundOver")
  ) {
    f.vx *= GROUND_FRICTION;
    if (Math.abs(f.vx) < 0.05) f.vx = 0;
  }

  // Arena clamp.
  if (f.x < ARENA.xMin) f.x = ARENA.xMin;
  if (f.x > ARENA.xMax) f.x = ARENA.xMax;
  if (f.depth < ARENA.depthMin) f.depth = ARENA.depthMin;
  if (f.depth > ARENA.depthMax) f.depth = ARENA.depthMax;
  f.wasGrounded = f.height <= GROUND_HEIGHT + 1e-6 && f.vheight <= 0;
}

function estimateRegularForwardJumpDistance(char: CharacterDef): number {
  const initialSpeed = char.regularJumpForwardSpeedX ?? REGULAR_JUMP_FORWARD_SPEED_X;
  const airControlSpeed = (char.walkSpeedX ?? DEFAULT_WALK_SPEED_X) * 0.7;
  const jumpVelocity = char.jumpVelocity ?? DEFAULT_JUMP_VELOCITY;

  let height = 0;
  let vheight = jumpVelocity;
  let ticks = 0;
  do {
    vheight -= GRAVITY;
    height += vheight;
    ticks++;
  } while (height > GROUND_HEIGHT || vheight > 0);

  return initialSpeed + Math.max(0, ticks - 1) * airControlSpeed;
}

/** Minimal physics used while a round is over (no input). */
function settlePhysics(state: GameState, f: Fighter): void {
  const grounded = f.height <= GROUND_HEIGHT + 1e-6 && f.vheight <= 0;
  applyPhysics(state, f, grounded);
}

// ---------------------------------------------------------------------------
// Hit resolution
// ---------------------------------------------------------------------------

interface WorldBox {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  h0: number;
  h1: number;
}

function toWorld(f: Fighter, b: Box): WorldBox {
  const cx = f.x + f.facing * b.x;
  const cz = f.depth + b.z;
  const ch = f.height + b.h;
  return {
    x0: cx - b.w,
    x1: cx + b.w,
    z0: cz - b.d,
    z1: cz + b.d,
    h0: ch - b.hh,
    h1: ch + b.hh,
  };
}

function overlap(a: WorldBox, b: WorldBox): boolean {
  return (
    a.x0 <= b.x1 &&
    a.x1 >= b.x0 &&
    a.z0 <= b.z1 &&
    a.z1 >= b.z0 &&
    a.h0 <= b.h1 &&
    a.h1 >= b.h0
  );
}

function defaultHurtbox(char: CharacterDef): Box {
  return {
    x: 0,
    z: 0,
    h: char.body.h,
    w: char.body.w,
    d: char.body.d,
    hh: char.body.h,
  };
}

interface PendingHit {
  atk: Fighter;
  vic: Fighter;
  hb: HitBox;
  blocked: boolean;
}

/**
 * Two passes so fighter order never matters: first find every connecting hit
 * against the pre-hit state, then apply them all. Two simultaneous punches
 * therefore both land (a trade) instead of the first-listed fighter winning.
 */
function resolveHits(state: GameState): void {
  const pending: PendingHit[] = [];

  for (const atk of state.fighters) {
    if (!atk.alive || atk.hitstop > 0) continue;
    const atkChar = state.characters[atk.characterId];
    const atkDef = atkChar.states[atk.state];
    if (!atkDef?.attack) continue;
    const frame = currentFrame(atk, atkChar);
    if (!frame.hitboxes || frame.hitboxes.length === 0) continue;

    for (const vic of state.fighters) {
      if (vic.id === atk.id || !vic.alive) continue;
      if (atk.team >= 0 && atk.team === vic.team) continue; // same side: no friendly fire
      if (vic.state === "knockdown") continue; // can't combo a downed fighter
      if (vic.invulnTicks > 0) continue; // just got up: protected
      if (atk.hitVictimIds.includes(vic.id)) continue; // once per swing

      const vicChar = state.characters[vic.characterId];
      const vicFrame = currentFrame(vic, vicChar);
      const hurtboxes = vicFrame.hurtboxes?.length
        ? vicFrame.hurtboxes
        : [defaultHurtbox(vicChar)];

      let landed: HitBox | null = null;
      outer: for (const hb of frame.hitboxes) {
        const whb = toWorld(atk, hb);
        for (const hurt of hurtboxes) {
          if (overlap(whb, toWorld(vic, hurt))) {
            landed = hb;
            break outer;
          }
        }
      }
      if (landed) {
        // Blocking: must face the attacker (judged on the pre-hit state).
        const attackerSide = atk.x >= vic.x ? 1 : -1;
        const blocked = vic.state === "block" && attackerSide === vic.facing;
        pending.push({ atk, vic, hb: landed, blocked });
        // No break: one swing hits everyone it touches (crowd-hit rule).
      }
    }
  }

  for (const { atk, vic, hb, blocked: blockedAtContact } of pending) {
    atk.hitVictimIds.push(vic.id);
    if (!vic.alive) continue; // already KO'd by another hit this same tick
    // Guard: a blocked hit drains guard by its full damage. The hit that
    // empties it is taken unblocked (guard break) and guard refills to full.
    // Re-check the block state: an earlier hit this same tick may have
    // already broken this victim's guard.
    let blocked = blockedAtContact && vic.state === "block";
    let guardBreak = false;
    if (blocked) {
      vic.guard -= hb.damage;
      if (vic.guard <= 0) {
        blocked = false;
        guardBreak = true;
        vic.guard = GUARD_MAX;
        vic.guardRegenTicks = 0;
      }
    }
    // A normal punch (one of the punch-combo states) that lands unblocked
    // earns the attacker a little MP, once per swing however many it hits.
    // Specials and dash attacks earn none.
    if (
      !blocked &&
      !atk.swingEarnedMp &&
      isNormalPunch(atk, state.characters[atk.characterId])
    ) {
      atk.mp = Math.min(MP_MAX, atk.mp + MP_GAIN_PUNCH_HIT);
      atk.swingEarnedMp = true;
    }
    applyHit(state, atk, vic, hb, blocked, guardBreak);
  }
}

function isNormalPunch(f: Fighter, char: CharacterDef): boolean {
  return char.combos?.punch?.includes(f.state) ?? false;
}

function applyHit(
  state: GameState,
  atk: Fighter,
  vic: Fighter,
  hb: HitBox,
  blocked: boolean,
  guardBreak = false,
): void {
  const vicChar = state.characters[vic.characterId];

  // Counter stance: if the defender's current state has an open counter
  // window, absorb the hit and punish the attacker instead — the defender
  // takes no damage (beyond optional non-lethal chip) and no hitstun.
  // Takes precedence over blocking: a counter is a read, not a guard.
  const counter = vicChar.states[vic.state]?.counter;
  if (counter && !vic.counterConsumed && vic.stateTicks <= counter.windowTicks) {
    absorbCounter(state, vic, vicChar, atk, counter);
    return;
  }

  // Blocked: heavily reduced effect, no knockdown.

  const damage = blocked ? Math.max(1, Math.round(hb.damage * 0.2)) : hb.damage;
  vic.health -= damage;

  // Hitstop for game feel.
  atk.hitstop = HITSTOP_TICKS;
  vic.hitstop = HITSTOP_TICKS;

  if (vic.health <= 0) {
    vic.health = 0;
    vic.alive = false;
    knockDown(vic, vicChar, atk.facing, hb);
    return;
  }

  if (blocked) {
    // Nudge position directly: vx would be overwritten by the block state's
    // movement handling before physics ever applied it.
    vic.x += atk.facing * (hb.knockbackX * 0.25);
    enterState(vic, vicChar, "block", true);
    return;
  }

  if (hb.knockdown || damage > HEAVY_HIT_KNOCKDOWN_DAMAGE) {
    knockDown(vic, vicChar, atk.facing, hb);
  } else {
    // Knockback REPLACES the victim's x-speed: someone walking into a punch
    // must be pushed away from the attacker, not keep drifting into them.
    vic.vx = atk.facing * hb.knockbackX;
    vic.vheight += hb.knockbackH;
    enterState(vic, vicChar, "hit");
    // A guard break stuns for at least GUARD_BREAK_STUN_TICKS. (If the
    // breaking hit knocks down instead, the knockdown is the punishment.)
    vic.hitstun = guardBreak ? Math.max(hb.hitstun, GUARD_BREAK_STUN_TICKS) : hb.hitstun;
  }
}

function knockDown(vic: Fighter, vicChar: CharacterDef, atkFacing: Facing, hb: HitBox): void {
  vic.vx = atkFacing * Math.max(hb.knockbackX, 6);
  vic.vheight += Math.max(hb.knockbackH, 8);
  vic.getUpTicks = KNOCKDOWN_GET_UP_TICKS;
  enterState(vic, vicChar, "knockdown");
}

/**
 * A counter stance absorbs the incoming hit and immediately punishes the
 * attacker with the state's declared punish hit. The punished attacker never
 * triggers their own counter (this path applies damage directly), so there is
 * no recursion. One counter per state activation.
 */
function absorbCounter(
  state: GameState,
  vic: Fighter,
  vicChar: CharacterDef,
  atk: Fighter,
  counter: CounterDef,
): void {
  vic.counterConsumed = true;

  // Optional chip cost — clamped so a counter can never kill its own holder.
  if (counter.chipDamage && counter.chipDamage > 0) {
    vic.health = Math.max(1, vic.health - counter.chipDamage);
  }

  // Both sides freeze briefly, same as any landed hit.
  atk.hitstop = HITSTOP_TICKS;
  vic.hitstop = HITSTOP_TICKS;

  const atkChar = state.characters[atk.characterId];
  const p = counter.punish;
  const punishBox: HitBox = {
    x: 0,
    z: 0,
    h: 0,
    w: 0,
    d: 0,
    hh: 0,
    damage: p.damage,
    hitstun: p.hitstun,
    knockbackX: p.knockbackX,
    knockbackH: p.knockbackH,
    knockdown: p.knockdown ?? false,
  };

  // The attacker is launched away from the counter-holder.
  const dir: Facing = atk.x >= vic.x ? 1 : -1;
  atk.health -= p.damage;
  if (atk.health <= 0) {
    atk.health = 0;
    atk.alive = false;
    knockDown(atk, atkChar, dir, punishBox);
    return;
  }
  if (p.knockdown || p.damage > HEAVY_HIT_KNOCKDOWN_DAMAGE) {
    knockDown(atk, atkChar, dir, punishBox);
    return;
  }
  // Knockback REPLACES the attacker's x-speed, same rule as applyHit: the
  // punished swing must carry them away from the counter-holder.
  atk.vx = dir * p.knockbackX;
  atk.vheight += p.knockbackH;
  enterState(atk, atkChar, "hit");
  atk.hitstun = p.hitstun;

  // The counter-holder follows through into the stance's declared follow-up
  // (default: the state's own `next`, e.g. idle), cancelling its recovery.
  const followUp = counter.next ?? vicChar.states[vic.state]?.next;
  if (followUp && followUp !== vic.state) enterState(vic, vicChar, followUp);
}

/**
 * Fire a state's heal once, when the animation reaches the declared frame.
 * Capped at the fighter's maxHealth (character maxHealth × spawn healthScale,
 * set in createFighter). Runs after advanceAnimation so the frame index is
 * current; a state interrupted before that frame never heals.
 */
function applyStateHeal(f: Fighter, char: CharacterDef): void {
  const def = char.states[f.state];
  if (!def?.heal || f.healApplied) return;
  if (f.frameIndex < (def.heal.atFrame ?? 0)) return;
  f.health = Math.min(f.maxHealth, f.health + def.heal.amount);
  f.healApplied = true;
}

// ---------------------------------------------------------------------------
// Round flow
// ---------------------------------------------------------------------------

function updateRoundFlow(state: GameState): void {
  const alive = state.fighters.filter((f) => f.alive);
  if (alive.length <= 1 && state.fighters.length >= 2) {
    state.phase = "roundOver";
    state.winnerId = alive.length === 1 ? alive[0].id : null;
    state.resetTicks = ROUND_RESET_TICKS;
  }
}
