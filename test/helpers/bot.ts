/**
 * Headless bot player for story mode (LEVEL-1-1.md "Debug"): it walks right
 * and punches what is in range, so the level and its balance can be checked
 * without a human. It only produces button presses, exactly like a keyboard,
 * and reads the state the way a player reads the screen.
 *
 * `runBots` plays a whole level with 1 or more bots and returns a report:
 * waves cleared, time taken, health lost per bot, how often the level failed.
 */

import {
  ENEMY_TEAM,
  createStageState,
  getStage,
  step,
  type Fighter,
  type GameState,
  type InputMap,
  type InputState,
} from "../../src/sim/index";

export function emptyPad(): InputState {
  return {
    left: false,
    right: false,
    up: false,
    down: false,
    jump: false,
    punch: false,
    kick: false,
    block: false,
  };
}

export interface BotOptions {
  /**
   * false (default): the plain bot, walk up and punch. true: it also holds
   * block when an enemy it is facing winds up a swing within reach (a careful
   * player).
   */
  blocks?: boolean;
}

/** Punch reach of a bro: hitbox out to 62 in front + the victim's half-width 22. */
const PUNCH_REACH_X = 78;
const PUNCH_REACH_DEPTH = 14;

function isHittable(o: Fighter): boolean {
  return o.alive && o.state !== "knockdown" && o.invulnTicks <= 0;
}

/** This tick's buttons for one bot. Pure: reads the state, changes nothing. */
export function botInput(s: GameState, me: Fighter, opts: BotOptions = {}): InputState {
  const pad = emptyPad();
  if (!me.alive) return pad;
  const foes = s.fighters.filter((f) => f.alive && f.team === ENEMY_TEAM);
  if (foes.length === 0) {
    pad.right = true; // nothing to fight: walk on
    return pad;
  }

  // Careful bot: block a swing that is coming at it from the front.
  if (opts.blocks) {
    for (const e of foes) {
      const def = s.characters[e.characterId].states[e.state];
      if (!def?.attack) continue;
      const side = e.x >= me.x ? 1 : -1;
      const close = Math.abs(e.x - me.x) <= 100 && Math.abs(e.depth - me.depth) <= 36;
      if (close && e.facing === -side && me.facing === side) {
        pad.block = true;
        return pad;
      }
    }
  }

  // Go for the nearest enemy (the way the enemies pick their target).
  let target = foes[0];
  let best = Infinity;
  for (const e of foes) {
    const d = Math.abs(e.x - me.x) + 2 * Math.abs(e.depth - me.depth);
    if (d < best) {
      best = d;
      target = e;
    }
  }

  const dx = target.x - me.x;
  const dz = target.depth - me.depth;
  const toward = dx >= 0 ? 1 : -1;
  const gap = Math.abs(dx);

  if (Math.abs(dz) > 8) {
    if (dz < 0) pad.up = true;
    else pad.down = true;
  }
  if (gap > 62) {
    if (toward > 0) pad.right = true;
    else pad.left = true;
    return pad;
  }
  if (me.facing !== toward && gap >= 1) {
    if (toward > 0) pad.right = true; // one tap turns it around
    else pad.left = true;
    return pad;
  }
  // Tap, never hold: Attack only acts on a fresh press.
  if (
    isHittable(target) &&
    gap <= PUNCH_REACH_X &&
    Math.abs(dz) <= PUNCH_REACH_DEPTH &&
    !me.prevInput.punch
  ) {
    pad.punch = true;
  }
  return pad;
}

export interface BotReport {
  players: number;
  seed: number;
  blocks: boolean;
  won: boolean;
  /** waves cleared, out of `waves` */
  wavesCleared: number;
  waves: number;
  ticks: number;
  seconds: number;
  /** total health each bot lost over the level (healing does not reduce it) */
  healthLost: number[];
  /** health each bot ended with */
  healthLeft: number[];
  /** bots lying knocked out at the end */
  knockedOut: number;
  /** times the "LEVEL FAILED" restart happened */
  failures: number;
}

export interface BotRun {
  report: BotReport;
  state: GameState;
}

/**
 * Play a stage with `players` bots until it is won or the tick budget runs
 * out. `onTick` sees the state after every step (for tests that watch).
 */
export function runBots(
  players: number,
  seed: number,
  opts: BotOptions & {
    stageId?: string;
    characterId?: string;
    budgetTicks?: number;
    onTick?: (s: GameState) => void;
  } = {},
): BotRun {
  const stageId = opts.stageId ?? "level-1-1";
  const def = getStage(stageId);
  const s = createStageState(
    stageId,
    Array.from({ length: players }, (_, i) => ({ id: i, characterId: opts.characterId ?? "brawler" })),
    seed,
  );
  const budget = opts.budgetTicks ?? 60 * 60 * 10;
  const healthLost = new Array<number>(players).fill(0);
  const lastHealth = s.stage!.players.map((p) => s.fighters.find((f) => f.id === p.id)!.health);
  let failures = 0;
  let prevPhase = s.stage!.phase;

  while (s.stage!.phase !== "won" && s.tick < budget) {
    const map: InputMap = {};
    for (const p of s.stage!.players) {
      const me = s.fighters.find((f) => f.id === p.id);
      if (me) map[p.id] = botInput(s, me, opts);
    }
    step(s, map);

    s.stage!.players.forEach((p, i) => {
      const me = s.fighters.find((f) => f.id === p.id);
      if (!me) return;
      if (me.health < lastHealth[i]) healthLost[i] += lastHealth[i] - me.health;
      lastHealth[i] = me.health;
    });
    if (s.stage!.phase === "failed" && prevPhase !== "failed") failures++;
    prevPhase = s.stage!.phase;
    opts.onTick?.(s);
  }

  const won = s.stage!.phase === "won";
  const bots = s.stage!.players.map((p) => s.fighters.find((f) => f.id === p.id)!);
  return {
    state: s,
    report: {
      players,
      seed,
      blocks: !!opts.blocks,
      won,
      wavesCleared: won ? def.waves.length : s.stage!.waveIndex,
      waves: def.waves.length,
      ticks: s.tick,
      seconds: Math.round((s.tick / 60) * 10) / 10,
      healthLost,
      healthLeft: bots.map((b) => b.health),
      knockedOut: bots.filter((b) => !b.alive).length,
      failures,
    },
  };
}

/** One plain-language line per run, for the console and the handoff notes. */
export function formatReport(r: BotReport): string {
  const who = `${r.players} bot${r.players === 1 ? "" : "s"}${r.blocks ? " (blocking)" : ""}`;
  const result = r.won ? "LEVEL CLEAR" : "did not finish";
  return (
    `${who}, seed ${r.seed}: ${result}, waves cleared ${r.wavesCleared}/${r.waves}, ` +
    `${r.seconds} s, health lost ${r.healthLost.join(" / ")}, ` +
    `health left ${r.healthLeft.join(" / ")}, restarts ${r.failures}`
  );
}
