/**
 * Character definition schema. Characters are DATA, not code: the engine reads
 * these definitions, so adding a fighter means adding a sprite sheet + a data
 * file with no engine changes. See CHARACTERS.md for the documented shape.
 *
 * Only sim-relevant data lives here (frame timing, boxes, movement, moves).
 * The `spriteSheet` path and `spriteRect` are consumed by the renderer only;
 * the simulation never touches an image.
 */

/** An axis-aligned box in the fighter's local space, relative to its origin
 * (feet center). +x is "forward" for a right-facing fighter and is mirrored
 * automatically by facing. */
export interface Box {
  /** forward offset from origin (mirrored by facing) */
  x: number;
  /** depth half-extent center offset */
  z: number;
  /** height offset from feet (positive = up) */
  h: number;
  /** half-width in x */
  w: number;
  /** half-extent in depth */
  d: number;
  /** half-extent in height */
  hh: number;
}

export interface HitBox extends Box {
  damage: number;
  /** hitstun applied to the victim, in ticks */
  hitstun: number;
  /** knockback in forward x (attacker-relative) */
  knockbackX: number;
  /** knockback in height (launch) */
  knockbackH: number;
  /** if true, victim is knocked down */
  knockdown?: boolean;
}

export interface Frame {
  id: string;
  /** [sx, sy, sw, sh] into the sprite sheet. Renderer-only. */
  spriteRect: [number, number, number, number];
  /** placeholder fill colour while real sprites don't exist. Renderer-only. */
  placeholderColor?: string;
  durationTicks: number;
  hitboxes?: HitBox[];
  hurtboxes?: Box[];
  /** one-shot velocity impulse applied when this frame is entered */
  impulse?: { x?: number; h?: number; z?: number };
  /** frame ids / move names this frame may cancel into (e.g. next combo hit) */
  cancelInto?: string[];
}

export type ControlMode = "free" | "locked";

export interface StateDef {
  /** ordered frame ids forming this state's animation */
  frames: string[];
  /** loop the animation (idle/walk) vs play once (attacks) */
  loop?: boolean;
  /** free = player can move/act; locked = committed (attacks, hitstun) */
  control: ControlMode;
  /** state to transition to when a non-looping animation finishes */
  next?: string;
  /** if true this state's frames carry hitboxes (an attack) */
  attack?: boolean;
  /** counter stance: absorb the first hit in a window, punish the attacker */
  counter?: CounterDef;
  /** self-heal: restore HP once when the animation reaches a frame */
  heal?: HealDef;
}

/**
 * A counter stance: while the state's counter window is open, the first hit
 * that would land is absorbed (no damage to the defender, optional non-lethal
 * chip) and the attacker is immediately punished with the declared punish hit.
 * One counter per state activation — it does not re-open until re-entry.
 */
export interface CounterDef {
  /** window length in ticks, counted from state entry (inclusive) */
  windowTicks: number;
  /** optional HP cost of absorbing a hit; clamped so it can never kill */
  chipDamage?: number;
  /** the hit applied to the attacker when the counter absorbs */
  punish: {
    damage: number;
    hitstun: number;
    knockbackX: number;
    knockbackH: number;
    /** force a knockdown regardless of the HEAVY_HIT_KNOCKDOWN_DAMAGE gate */
    knockdown?: boolean;
  };
  /**
   * state entered on a successful absorb; defaults to the current state's
   * own `next` (e.g. idle), which cleanly cancels the stance's recovery
   */
  next?: string;
}

/**
 * A heal: restores HP once, when the animation reaches `atFrame`. Capped at
 * the character's maxHealth. A state interrupted before that frame simply
 * never fires the heal.
 */
export interface HealDef {
  /** HP restored */
  amount: number;
  /** frame index within the state that triggers the heal; default 0 */
  atFrame?: number;
}

export interface Special {
  name: string;
  /** discrete input tokens, in order. Tokens: forward,back,up,down,jump,punch,kick,block */
  inputSequence: string[];
  /** how many ticks the whole sequence may span */
  windowTicks: number;
  /** state to enter when the sequence matches */
  state: string;
  /** MP spent when the move starts; the move can't fire with less MP than this */
  mpCost: number;
}

/**
 * Enemy brain parameters (LEVEL-1-1.md "Enemy brain"). A fighter spawned from
 * a character that has an `ai` block is AI-controlled. Read only by the brain
 * (src/sim/ai.ts, task S5); the rest of the engine ignores it.
 */
export interface AiParams {
  /** re-decide every N ticks */
  thinkTicks: number;
  /** close enough to punch, in x and in depth */
  attackRangeX: number;
  attackRangeDepth: number;
  /** % per decision when in range */
  attackChance: number;
  /** % per decision when in range */
  blockChance: number;
  /** how many punches of its chain it presses */
  comboHits: number;
  /** backs off this long after finishing a string */
  retreatTicks: number;
  /** runs when further than this in x (0 = never) */
  runRangeX: number;
  /** % to block when its target starts an attack within 100 */
  reactBlockChance: number;
  /** fires its special when the target's x distance is in [min, max] and MP allows */
  specialRangeX?: [number, number];
}

export interface CharacterDef {
  id: string;
  name: string;
  /** character-select portrait path, renderer-only. */
  portrait?: string;
  /** sprite sheet path, renderer-only. May be null for placeholder rendering. */
  spriteSheet: string | null;
  /**
   * Extra sheets with the same cell layout as `spriteSheet` (e.g. the girls'
   * RI uniform). Renderer-only: a fighter draws with sheet `id % (1 + n)`,
   * 0 = `spriteSheet`. The sim never reads it.
   */
  spriteVariants?: string[];
  /** fill colour for the whole character while it has no sprite sheet. Renderer-only. */
  placeholderColor?: string;
  /** body half-extents used for the default hurtbox and body collision */
  body: { w: number; d: number; h: number };
  /** optional; defaults to MAX_HEALTH */
  maxHealth?: number;
  walkSpeedX?: number;
  walkSpeedDepth?: number;
  runSpeedX?: number;
  jumpVelocity?: number;
  regularJumpForwardSpeedX?: number;
  regularJumpForwardSpeedDepth?: number;
  doubleJumpDashSpeedX?: number;
  doubleJumpDashSpeedDepth?: number;
  doubleJumpDashHeight?: number;
  doubleJumpDashGravity?: number;
  doubleJumpDashDistanceMultiplier?: number;
  frames: Frame[];
  states: Record<string, StateDef>;
  /** ground combo chain: pressing the key again during a cancel window advances */
  combos?: Record<string, string[]>;
  specials: Special[];
  /** present only on enemies: makes the fighter AI-controlled (see AiParams) */
  ai?: AiParams;
}
