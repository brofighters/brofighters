/**
 * Enemy brain (LEVEL-1-1.md "Enemy brain", task S5).
 *
 * An AI fighter is an ordinary fighter whose buttons come from here instead of
 * a keyboard. `think` is called from inside step() for every fighter whose
 * character has an `ai` block and who has no entry in the input map. Its only
 * outputs are that tick's InputState, the fighter's new memory, and the RNG
 * seed after any dice it rolled. It is PURE: it reads the state and changes
 * nothing; step() stores the memory and the seed.
 *
 * One brain for every enemy; behaviour differs only through AiParams.
 *
 * Engine facts it works around (all in step.ts):
 * - No auto-facing: to hit someone behind it, it taps toward them first.
 * - Buttons act on the press, so it never holds Attack: it checks its own
 *   `prevInput` and presses only when the button was up last tick.
 * - A special is taps in strict order; pressing block + direction + attack on
 *   ONE tick (after a tick with those buttons up) pushes them in that order.
 * - Run = tap a direction twice, then hold.
 * - Fighters don't push each other, so each enemy takes a "slot" around its
 *   target; only the first `maxAttackersPerPlayer` slots may attack, from
 *   opposite sides, and the rest hover further out.
 * - A knocked-down or blinking target can't be hit: nobody swings at one.
 */

import { ARENA, COMMAND_BUFFER_TICKS, GROUND_HEIGHT } from "./constants";
import type { CharacterDef, Frame, Special } from "./characters/types";
import { emptyInput, type InputState } from "./input";
import { nextInt, type RngState } from "./prng";
import { getStage } from "./stages/index";
import type { AiMemory, Facing, Fighter, GameState } from "./types";

/** Attackers allowed per target when there is no stage to say (versus tests). */
export const AI_DEFAULT_MAX_ATTACKERS = 2;
/** Decision ticks are offset by id x this, so a wave doesn't think in unison. */
export const AI_THINK_STAGGER = 5;
/** It only switches target when another foe is nearer by more than this. */
export const AI_TARGET_STICKINESS = 40;
/** A reactive block is considered when the target starts an attack this close. */
export const AI_REACT_RANGE_X = 100;
export const AI_REACT_RANGE_DEPTH = 40;
/** A block is held this many ticks (rolled). */
export const AI_BLOCK_TICKS_MIN = 20;
export const AI_BLOCK_TICKS_MAX = 40;
/** How far from its target an attacker stands to punch. */
export const AI_ATTACK_STAND_X = 52;
/** How far attackers back off while their target is down or blinking. */
export const AI_STANDOFF_X = 110;
/** Hover slots: distance from the target and depth offset, cycled by slot. */
export const AI_HOVER_X = [120, 140, 160];
export const AI_HOVER_DEPTH = [40, -40, 75, -75, 0];
/** Depth gap an enemy keeps from its target while walking round to the far side. */
export const AI_PASS_DEPTH = 40;
/**
 * The leader closer than this to its target (in x) keeps fighting from the
 * side it faces, instead of the side it is on: standing on top of a player
 * who wobbles 1-2 px, "the side it is on" flips every tick and the enemy
 * walks left, right, left... forever (found in task S6).
 */
export const AI_SIDE_DEADZONE = 16;
/** Enemies keep this far inside the screen edges (story mode). */
export const AI_SCREEN_INSET = 24;

const DEPTH_INSET = 4;
/** Stop walking this close to the goal; start again only once this far off. */
const ARRIVE_X = 4;
const ARRIVE_X_RUNNING = 6;
const ARRIVE_DEPTH = 3;
const LEAVE_X = 12;
const LEAVE_DEPTH = 8;
/** Another enemy this close to my standing spot counts as "on it". */
const CROWD_X = 24;
const CROWD_DEPTH = 10;
const NUDGE_ATTACKER = [0, 14, -14];
const NUDGE_HOVER = [0, 18, -18, 36, -36];

export interface AiThought {
  /** this tick's buttons */
  input: InputState;
  /** the fighter's new memory (step() stores it on Fighter.ai) */
  memory: AiMemory;
  /** state.rng.seed after this brain's dice (step() stores it) */
  rngSeed: number;
}

export function createAiMemory(): AiMemory {
  return {
    plan: "idle",
    planTicks: 0,
    targetId: null,
    slot: -1,
    comboStep: 0,
    settled: false,
    nudge: 0,
    pending: false,
    seenTargetState: "",
  };
}

/** Attackers allowed on one target at a time (the stage's number, or the default). */
export function maxAttackersPerTarget(state: GameState): number {
  return state.stage ? getStage(state.stage.id).maxAttackersPerPlayer : AI_DEFAULT_MAX_ATTACKERS;
}

/** True when this fighter can be hit right now (resolveHits skips the rest). */
export function isHittable(o: Fighter): boolean {
  return o.alive && o.state !== "knockdown" && o.invulnTicks <= 0;
}

export function think(state: GameState, f: Fighter): AiThought {
  const char = state.characters[f.characterId];
  const p = char?.ai;
  const mem: AiMemory = { ...(f.ai ?? createAiMemory()) };
  const rng: RngState = { seed: state.rng.seed };
  const input = emptyInput();
  const done = (): AiThought => ({ input, memory: mem, rngSeed: rng.seed });
  if (!p) return done();

  if (!f.alive) {
    Object.assign(mem, createAiMemory(), { plan: "ko" });
    return done();
  }
  // Hitstop: the engine ignores this tick's buttons completely (and does not
  // even record them), so the brain's clock stops too.
  if (f.hitstop > 0) return done();

  const stateDef = char.states[f.state];
  // A swing the brain didn't plan (a test scripted it) still has to play out.
  if (stateDef?.attack && mem.plan !== "attack" && mem.plan !== "special") {
    mem.plan = "attack";
    mem.planTicks = 0;
  }
  const committed = mem.plan === "attack" || mem.plan === "special";
  const decisionTick = (state.tick + f.id * AI_THINK_STAGGER) % Math.max(1, p.thinkTicks) === 0;

  // --- Target: nearest living fighter on another team, re-picked every decision.
  let target = mem.targetId === null ? undefined : state.fighters.find((o) => o.id === mem.targetId);
  if (target && !isFoe(f, target)) target = undefined;
  if (!target || (decisionTick && !committed)) {
    let picked = pickTarget(state, f);
    // Stick with the current target unless someone else is clearly nearer;
    // otherwise two players standing together make it flip back and forth.
    if (
      target &&
      picked &&
      picked.id !== target.id &&
      targetScore(f, target) <= targetScore(f, picked) + AI_TARGET_STICKINESS
    ) {
      picked = target;
    }
    if (picked?.id !== target?.id) {
      mem.slot = -1;
      mem.settled = false;
      mem.nudge = 0;
      mem.pending = false;
      mem.seenTargetState = picked?.state ?? "";
    }
    target = picked;
  }
  if (!target) {
    Object.assign(mem, createAiMemory());
    return done();
  }
  mem.targetId = target.id;
  const targetStartedAttack =
    isAttacking(state, target) && mem.seenTargetState !== target.state;
  mem.seenTargetState = target.state;

  // --- Hitstun / knockdown: no buttons do anything.
  if (!stateDef || (stateDef.control === "locked" && !stateDef.attack) || f.dashRecoveryTicks > 0) {
    mem.plan = "stunned";
    mem.planTicks = 0;
    mem.comboStep = 0;
    mem.settled = false;
    mem.pending = false;
    return done();
  }

  // --- Slot around the target. Hoverers move up when an attack slot frees.
  const maxAtt = maxAttackersPerTarget(state);
  if (mem.slot < 0 || (decisionTick && !committed && mem.slot >= maxAtt)) {
    const slot = claimSlot(state, f, target, maxAtt, mem.slot);
    if (slot !== mem.slot) {
      mem.slot = slot;
      mem.settled = false;
      mem.nudge = 0;
    }
  }

  const dx = target.x - f.x;
  const adx = Math.abs(dx);
  const adz = Math.abs(target.depth - f.depth);
  const toward: Facing = dx > 0 ? 1 : dx < 0 ? -1 : f.facing;
  const facingTarget = adx < 1 || f.facing === toward;
  const hittable = isHittable(target);
  const grounded = f.height <= GROUND_HEIGHT + 1e-6 && f.vheight <= 0;

  // --- Mid-swing: press the next hit of the string inside its cancel window.
  if (mem.plan === "attack" || (mem.plan === "special" && mem.planTicks === 0)) {
    if (stateDef.attack) {
      mem.comboStep = f.comboIndex + 1;
      if (
        mem.plan === "attack" &&
        hittable &&
        !f.prevInput.punch &&
        nextHitOpen(f, char, p.comboHits)
      ) {
        input.punch = true;
        mem.comboStep++;
      }
      return done();
    }
    // The string is over (or never started): back off, then come again.
    mem.comboStep = 0;
    mem.settled = false;
    if (p.retreatTicks > 0) {
      mem.plan = "retreat";
      mem.planTicks = p.retreatTicks + 1;
    } else {
      mem.plan = "approach";
      mem.planTicks = 0;
    }
  }

  // Everything below needs free control on the ground.
  if (stateDef.control !== "free" || !grounded) return done();

  const blinking = f.invulnTicks > 0;
  const canBlock = !!char.states.block;
  const bounds = moveBounds(state);

  // --- Reactive block: the target just started an attack close by.
  if (
    !blinking &&
    canBlock &&
    mem.plan !== "block" &&
    p.reactBlockChance > 0 &&
    targetStartedAttack &&
    adx <= AI_REACT_RANGE_X &&
    adz <= AI_REACT_RANGE_DEPTH
  ) {
    if (nextInt(rng, 0, 99) < p.reactBlockChance) {
      mem.plan = "block";
      mem.planTicks = nextInt(rng, AI_BLOCK_TICKS_MIN, AI_BLOCK_TICKS_MAX) + 1;
    }
  }

  // --- Special, second half: last tick every button was up, so pressing the
  // whole sequence now gives three fresh presses in the right order.
  if (mem.plan === "special") {
    const sp = specialFor(char);
    const band = p.specialRangeX;
    const ok =
      !!sp &&
      !!band &&
      !blinking &&
      hittable &&
      facingTarget &&
      adx >= band[0] &&
      adx <= band[1] &&
      adz <= p.attackRangeDepth &&
      f.mp >= sp.mpCost;
    if (ok && sp) {
      if (anyHeld(f.prevInput, sp, f.facing)) return done(); // still releasing
      pressSequence(input, sp, f.facing);
      mem.planTicks = 0;
      return done();
    }
    mem.plan = "approach";
    mem.planTicks = 0;
  }

  // --- Holding a block.
  if (mem.plan === "block") {
    mem.planTicks--;
    if (mem.planTicks > 0 && canBlock) {
      // Facing is frozen while blocking, and a block only works face-on.
      if (!facingTarget) input[dirKey(toward)] = true;
      else input.block = true;
      return done();
    }
    mem.plan = "approach";
    mem.planTicks = 0;
    mem.settled = false;
    // Let go of block for this one tick, so a block rolled right after this
    // one is a new block, not the old one held on past AI_BLOCK_TICKS_MAX.
    mem.pending = false;
    return done();
  }

  // --- Backing off after a string.
  if (mem.plan === "retreat") {
    mem.planTicks--;
    if (mem.planTicks > 0) {
      const away = (toward === 1 ? -1 : 1) as Facing;
      const nx = f.x + away * 4;
      if (nx >= bounds.x0 && nx <= bounds.x1) input[dirKey(away)] = true;
      return done();
    }
    mem.plan = "approach";
    mem.planTicks = 0;
    mem.settled = false;
  }

  // --- Standing plans: walk to my spot, face the target, maybe act.
  const attacker = mem.slot < maxAtt;
  const order = attackOrder(state, f, target, maxAtt);
  const base = baseSpot(target, mem.slot, maxAtt, hittable, bounds, order);
  // Checked on decisions and whenever it is standing still, so two enemies
  // that arrive on one spot part at once.
  if (decisionTick || mem.settled) mem.nudge = pickNudge(state, f, base, attacker, bounds);
  const goalX = base.x;
  let goalZ = clamp(base.z + mem.nudge, bounds.z0, bounds.z1);
  // My spot is on the other side of the target: walk ROUND them (up or down
  // the field), not through them, and don't swing on the way. Otherwise the
  // enemy heading for the far side stops on top of the near-side attacker.
  const spotSide: Facing = base.x >= target.x ? 1 : -1;
  const onMySide =
    mem.settled ||
    (attacker && order.rank === 0 && adx < AI_SIDE_DEADZONE) ||
    (f.x >= target.x ? 1 : -1) === spotSide;
  if (!onMySide) {
    const up = target.depth - AI_PASS_DEPTH;
    const down = target.depth + AI_PASS_DEPTH;
    const preferDown = f.depth >= target.depth;
    goalZ = preferDown ? (down <= bounds.z1 ? down : up) : up >= bounds.z0 ? up : down;
  }
  const inRange = onMySide && adx <= p.attackRangeX && adz <= p.attackRangeDepth;

  if (attacker && hittable && !blinking) {
    if (decisionTick) mem.pending = true;
    if (mem.pending) {
      const sp = specialFor(char);
      const band = p.specialRangeX;
      if (
        sp &&
        band &&
        adx >= band[0] &&
        adx <= band[1] &&
        adz <= p.attackRangeDepth &&
        f.mp >= sp.mpCost
      ) {
        mem.pending = false;
        if (facingTarget && nextInt(rng, 0, 99) < p.attackChance) {
          // First half: one tick with every button up.
          mem.plan = "special";
          mem.planTicks = 1;
          return done();
        }
      } else if (inRange) {
        // Not facing yet: the decision waits (pending) while it turns.
        if (facingTarget && !f.prevInput.punch && !punchWouldFireSpecial(f, char, state.tick)) {
          mem.pending = false;
          const roll = nextInt(rng, 0, 99);
          if (roll < p.attackChance) {
            input.punch = true;
            mem.plan = "attack";
            mem.planTicks = 0;
            mem.comboStep = 1;
            return done();
          }
          if (roll < p.attackChance + p.blockChance && canBlock) {
            mem.plan = "block";
            mem.planTicks = nextInt(rng, AI_BLOCK_TICKS_MIN, AI_BLOCK_TICKS_MAX);
            input.block = true;
            return done();
          }
        }
      } else {
        mem.pending = false;
      }
    }
  } else {
    mem.pending = false;
  }

  // Movement, with a dead zone so it doesn't jitter on its spot.
  const ex = goalX - f.x;
  const ez = goalZ - f.depth;
  const arriveX = f.runDirection !== 0 ? ARRIVE_X_RUNNING : ARRIVE_X;
  if (mem.settled && (Math.abs(ex) > LEAVE_X || Math.abs(ez) > LEAVE_DEPTH)) mem.settled = false;
  if (!mem.settled && Math.abs(ex) <= arriveX && Math.abs(ez) <= ARRIVE_DEPTH) mem.settled = true;

  if (!mem.settled) {
    if (Math.abs(ex) > arriveX) {
      const dir: Facing = ex > 0 ? 1 : -1;
      const key = dirKey(dir);
      // Run (prefect): tap, release, tap, hold. All read off the fighter's own
      // state, so no extra memory: if the key is down but we're not running
      // yet, let go for a tick so the next press counts as a fresh tap.
      const wantRun = !blinking && p.runRangeX > 0 && adx > p.runRangeX;
      const releaseForTap = wantRun && f.runDirection !== dir && f.prevInput[key];
      if (!releaseForTap) input[key] = true;
    }
    if (Math.abs(ez) > ARRIVE_DEPTH) {
      if (ez < 0) input.up = true;
      else input.down = true;
    }
  } else if (!facingTarget) {
    input[dirKey(toward)] = true; // one tap turns it around
  }

  mem.plan = blinking ? "enter" : !attacker || !hittable ? "hover" : inRange ? "wait" : "approach";
  mem.planTicks = 0;
  return done();
}

// ---------------------------------------------------------------------------
// Helpers (all read-only)
// ---------------------------------------------------------------------------

function isFoe(f: Fighter, o: Fighter): boolean {
  return o.alive && o.id !== f.id && (f.team < 0 || o.team !== f.team);
}

function isAlly(f: Fighter, o: Fighter): boolean {
  return o.alive && o.id !== f.id && f.team >= 0 && o.team === f.team;
}

/** How far a foe is, for choosing a target: x distance + 2 x depth distance. */
function targetScore(f: Fighter, o: Fighter): number {
  return Math.abs(o.x - f.x) + 2 * Math.abs(o.depth - f.depth);
}

/** Nearest foe by targetScore; ties go to list order. */
function pickTarget(state: GameState, f: Fighter): Fighter | undefined {
  let best: Fighter | undefined;
  let bestScore = Infinity;
  for (const o of state.fighters) {
    if (!isFoe(f, o)) continue;
    const score = targetScore(f, o);
    if (score < bestScore) {
      bestScore = score;
      best = o;
    }
  }
  return best;
}

function isAttacking(state: GameState, o: Fighter): boolean {
  return state.characters[o.characterId]?.states[o.state]?.attack === true;
}

/**
 * Where the attackers on one target stand. The one with the lowest id is the
 * "leader": it fights from whichever side of the target it is on (so a lone
 * enemy never walks round anybody; if the player steps past it, it just
 * turns). The next attacker takes the opposite side, the third the leader's
 * side again, and so on. Read off positions every tick, so nothing to store.
 */
function attackOrder(
  state: GameState,
  f: Fighter,
  target: Fighter,
  maxAtt: number,
): { rank: number; leaderSide: Facing } {
  let rank = 0;
  let leader = f;
  for (const o of state.fighters) {
    if (!isAlly(f, o) || !o.ai || o.ai.targetId !== target.id) continue;
    if (o.ai.slot < 0 || o.ai.slot >= maxAtt) continue;
    if (o.id < f.id) rank++;
    if (o.id < leader.id) leader = o;
  }
  const ldx = leader.x - target.x;
  const leaderSide: Facing = Math.abs(ldx) < AI_SIDE_DEADZONE ? leader.facing : ldx >= 0 ? 1 : -1;
  return { rank, leaderSide };
}

/**
 * Slots 0..maxAtt-1 may attack; the rest hover. An enemy takes the lowest
 * free attack slot, else keeps its hover slot, else the lowest free hover
 * slot. Other brains' memories were already stored by step() this tick, so
 * two enemies never claim the same slot.
 */
function claimSlot(
  state: GameState,
  f: Fighter,
  target: Fighter,
  maxAtt: number,
  current: number,
): number {
  const taken = new Set<number>();
  for (const o of state.fighters) {
    if (isAlly(f, o) && o.ai && o.ai.targetId === target.id && o.ai.slot >= 0) taken.add(o.ai.slot);
  }
  for (let k = 0; k < maxAtt; k++) if (!taken.has(k)) return k;
  if (current >= maxAtt && !taken.has(current)) return current;
  let h = maxAtt;
  while (taken.has(h)) h++;
  return h;
}

interface Bounds {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** Where an enemy may choose to walk: the arena, and in story mode the screen. */
function moveBounds(state: GameState): Bounds {
  let x0 = ARENA.xMin;
  let x1 = ARENA.xMax;
  if (state.stage) {
    const def = getStage(state.stage.id);
    x0 = Math.max(x0, state.stage.scrollX + AI_SCREEN_INSET);
    x1 = Math.min(x1, state.stage.scrollX + def.viewWidth - AI_SCREEN_INSET);
  }
  return { x0, x1, z0: ARENA.depthMin + DEPTH_INSET, z1: ARENA.depthMax - DEPTH_INSET };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** The standing spot of a slot (before the anti-stacking nudge). */
function baseSpot(
  target: Fighter,
  slot: number,
  maxAtt: number,
  hittable: boolean,
  b: Bounds,
  order: { rank: number; leaderSide: Facing },
): { x: number; z: number } {
  let side: Facing;
  let dist: number;
  let dz: number;
  if (slot < maxAtt) {
    side = (order.rank % 2 === 0 ? order.leaderSide : -order.leaderSide) as Facing;
    const ring = order.rank >> 1;
    dist = (hittable ? AI_ATTACK_STAND_X : AI_STANDOFF_X) + ring * 10;
    dz = ring === 0 ? 0 : ring % 2 === 1 ? 14 : -14;
  } else {
    // Hover slots alternate sides: right, left, right...
    const h = slot - maxAtt;
    side = h % 2 === 0 ? 1 : -1;
    dist = AI_HOVER_X[h % AI_HOVER_X.length];
    dz = AI_HOVER_DEPTH[h % AI_HOVER_DEPTH.length];
  }
  let x = target.x + side * dist;
  if (x < b.x0 || x > b.x1) {
    // No room on that side (target against a wall): stand on the other side.
    const other = target.x - side * dist;
    x = other >= b.x0 && other <= b.x1 ? other : clamp(x, b.x0, b.x1);
  }
  return { x, z: clamp(target.depth + dz, b.z0, b.z1) };
}

/**
 * Fighters don't push each other, so if an ally with a lower id is already on
 * my spot (two targets standing together, or spots squeezed by a wall), I
 * stand a little up or down the field instead. Returns the depth offset.
 */
function pickNudge(
  state: GameState,
  f: Fighter,
  base: { x: number; z: number },
  attacker: boolean,
  b: Bounds,
): number {
  for (const off of attacker ? NUDGE_ATTACKER : NUDGE_HOVER) {
    const z = base.z + off;
    if (z < b.z0 || z > b.z1) continue;
    let crowded = false;
    for (const o of state.fighters) {
      if (!isAlly(f, o) || o.id >= f.id) continue;
      if (Math.abs(o.x - base.x) < CROWD_X && Math.abs(o.depth - z) < CROWD_DEPTH) {
        crowded = true;
        break;
      }
    }
    if (!crowded) return off;
  }
  return 0;
}

function dirKey(dir: Facing): "left" | "right" {
  return dir === 1 ? "right" : "left";
}

function currentFrame(f: Fighter, char: CharacterDef): Frame | undefined {
  const def = char.states[f.state];
  if (!def) return undefined;
  const id = def.frames[Math.min(f.frameIndex, def.frames.length - 1)];
  return char.frames.find((fr) => fr.id === id);
}

/**
 * True when pressing Attack now would chain into the next hit and the brain
 * still has hits to press. It waits for the recovery frame, so it never cuts
 * its own active frame short.
 */
function nextHitOpen(f: Fighter, char: CharacterDef, comboHits: number): boolean {
  if (!f.comboKey || f.comboIndex + 1 >= comboHits) return false;
  const next = char.combos?.[f.comboKey]?.[f.comboIndex + 1];
  if (!next) return false;
  const frame = currentFrame(f, char);
  if (!frame?.cancelInto?.includes(next)) return false;
  const def = char.states[f.state];
  const isLastFrame = f.frameIndex >= def.frames.length - 1;
  return !frame.hitboxes?.length || isLastFrame;
}

/** The special the brain may fire: the character's first one. */
function specialFor(char: CharacterDef): Special | undefined {
  return char.specials[0];
}

/** Keys a special's tokens map to, given the facing "forward" is judged by. */
function sequenceKeys(sp: Special, facing: Facing): (keyof InputState)[] {
  const keys: (keyof InputState)[] = [];
  for (const token of sp.inputSequence) {
    if (token === "forward") keys.push(dirKey(facing));
    else if (token === "back") keys.push(dirKey(facing === 1 ? -1 : 1));
    else if (token === "block" || token === "up" || token === "down") keys.push(token);
    else if (token === "jump" || token === "punch") keys.push(token);
  }
  return keys;
}

function anyHeld(prev: InputState, sp: Special, facing: Facing): boolean {
  return sequenceKeys(sp, facing).some((k) => prev[k]);
}

function pressSequence(input: InputState, sp: Special, facing: Facing): void {
  for (const k of sequenceKeys(sp, facing)) input[k] = true;
}

/**
 * Would a plain Attack press this tick complete a special by accident? (For
 * example: the teacher blocked, stepped forward, and now wants a normal
 * punch.) If so the brain waits; the old taps expire within half a second.
 */
function punchWouldFireSpecial(f: Fighter, char: CharacterDef, tick: number): boolean {
  if (char.specials.length === 0) return false;
  const live = f.commandBuffer.filter((c) => c.tick >= tick - COMMAND_BUFFER_TICKS);
  for (const sp of char.specials) {
    const seq = sp.inputSequence;
    const lead = seq.length - 1;
    if (seq[lead] !== "punch" || f.mp < sp.mpCost || live.length < lead) continue;
    const start = live.length - lead;
    let match = true;
    for (let i = 0; i < lead; i++) {
      if (live[start + i].token !== seq[i]) {
        match = false;
        break;
      }
    }
    if (match && (lead === 0 || tick - live[start].tick <= sp.windowTicks)) return true;
  }
  return false;
}
