/**
 * Story-mode stage flow (LEVEL-1-1.md "Engine additions" 5-8, "Stage script",
 * "Flow"). Everything here runs inside step(), driven only by the stage data
 * and the current GameState, so the couch game, the room server and client
 * prediction all advance a stage identically.
 *
 * Phases: intro -> fight (wave 1) -> advance -> fight (wave 2) ... -> won.
 * Everyone knocked out in any phase -> failed -> the current wave restarts.
 */

import { ALL_CHARACTERS } from "./characters/index";
import { ARENA, GROUND_HEIGHT } from "./constants";
import { getStage, type StageDef } from "./stages/index";
import type { Facing, Fighter, GameState, QueuedEnemy, StagePhase, StagePlayer } from "./types";
import { createFighter, createGameState, type SpawnConfig } from "./world";

/** Story-mode teams: players can't hit players, enemies can't hit enemies. */
export const PLAYER_TEAM = 0;
export const ENEMY_TEAM = 1;
/** Living players stay this far inside the screen's left and right edges. */
export const SCREEN_WALL_MARGIN = 40;
/** In "advance" the screen's left edge chases (front-most living player x - this). */
export const SCROLL_LEAD = 400;
/** Most the screen scrolls in one tick. */
export const SCROLL_MAX_SPEED = 6;
/**
 * Enemies appear this far INSIDE the screen edge (the spec said 60 outside;
 * changed in S3 because an enemy standing there is out of every punch's
 * reach while it has no brain to walk in — see LEVEL-1-1.md).
 */
export const ENEMY_SPAWN_INSET = 60;
/** Spawn blink: the new enemy can't be hit for this long. */
export const ENEMY_SPAWN_INVULN_TICKS = 30;
/** A dead enemy is removed once it has lain on the floor longer than this. */
export const ENEMY_REMOVE_KO_TICKS = 90;
/** "LEVEL FAILED" lasts this long, then the current wave restarts. */
export const STAGE_RESTART_TICKS = 180;
export const FIRST_ENEMY_ID = 1000;
/** Depths cycled by the extra per-player enemies (sides alternate right/left). */
const EXTRA_ENEMY_DEPTHS = [50, 150, 100, 75, 125];

/**
 * Build the starting state of a stage: players on team 0 in the left third of
 * the first screen, facing right, phase "intro". Characters = bros + enemies.
 */
export function createStageState(stageId: string, players: StagePlayer[], seed = 1): GameState {
  const def = getStage(stageId);
  if (players.length === 0) throw new Error("A stage needs at least one player");
  const scrollX = def.waves[0]?.lockX ?? 0;
  const state = createGameState(ALL_CHARACTERS, stagePlayerSpawns(players, scrollX), seed);
  state.stage = {
    id: def.id,
    waveIndex: 0,
    phase: "intro",
    phaseTicks: 0,
    scrollX,
    queue: [],
    nextEnemyId: FIRST_ENEMY_ID,
    players: players.map((p) => ({ id: p.id, characterId: p.characterId })),
  };
  return state;
}

/**
 * Player start spots: left third of the screen, x 28 apart and up to 4 depth
 * rows 40 apart, so no two hurtboxes overlap (8 players fit in x 120-316).
 */
export function stagePlayerSpawns(players: StagePlayer[], scrollX: number): SpawnConfig[] {
  const rows = Math.min(players.length, 4);
  const midDepth = (ARENA.depthMin + ARENA.depthMax) / 2;
  return players.map((p, i) => ({
    id: p.id,
    characterId: p.characterId,
    x: scrollX + 120 + i * 28,
    depth: midDepth + ((i % rows) - (rows - 1) / 2) * 40,
    facing: 1 as Facing,
    team: PLAYER_TEAM,
  }));
}

/** Enemies allowed on the field at once for this many players. */
export function maxAliveEnemies(def: StageDef, playerCount: number): number {
  return Math.min(def.maxAlive.cap, def.maxAlive.base + def.maxAlive.perPlayer * playerCount);
}

/**
 * A wave's spawn order: the listed enemies first (teacher health scaled by
 * player count), then `extraPerPlayer.count` extra per player beyond the
 * first, alternating right / left.
 */
export function buildWaveQueue(def: StageDef, waveIndex: number, playerCount: number): QueuedEnemy[] {
  const extraPlayers = Math.max(0, playerCount - 1);
  const queue: QueuedEnemy[] = def.waves[waveIndex].enemies.map((e) => ({
    characterId: e.characterId,
    side: e.side,
    depth: e.depth,
    healthScale: 1 + (e.healthPerExtraPlayer ?? 0) * extraPlayers,
  }));
  const extras = def.extraPerPlayer.count * extraPlayers;
  for (let k = 0; k < extras; k++) {
    queue.push({
      characterId: def.extraPerPlayer.characterId,
      side: k % 2 === 0 ? "right" : "left",
      depth: EXTRA_ENEMY_DEPTHS[k % EXTRA_ENEMY_DEPTHS.length],
      healthScale: 1,
    });
  }
  return queue;
}

function isGrounded(f: Fighter): boolean {
  return f.height <= GROUND_HEIGHT + 1e-6 && f.vheight <= 0;
}

function isLivingPlayer(f: Fighter): boolean {
  return f.team === PLAYER_TEAM && f.alive;
}

function isLivingEnemy(f: Fighter): boolean {
  return f.team === ENEMY_TEAM && f.alive;
}

/**
 * Screen walls: living players stay inside [scrollX + 40, scrollX + view - 40].
 * Enemies and knocked-out bodies are only held by the arena (in applyPhysics).
 * Runs after everyone moves and before hits resolve.
 */
export function applyScreenWalls(state: GameState): void {
  const stage = state.stage;
  if (!stage) return;
  const def = getStage(stage.id);
  const minX = stage.scrollX + SCREEN_WALL_MARGIN;
  const maxX = stage.scrollX + def.viewWidth - SCREEN_WALL_MARGIN;
  for (const f of state.fighters) {
    if (!isLivingPlayer(f)) continue;
    if (f.x < minX) f.x = minX;
    if (f.x > maxX) f.x = maxX;
  }
}

/** Advance the stage by one tick. Called by step() after hits resolve. */
export function updateStage(state: GameState): void {
  const stage = state.stage;
  if (!stage) return;
  const def = getStage(stage.id);
  stage.phaseTicks++;

  updateKnockedOut(state);

  if (
    (stage.phase === "intro" || stage.phase === "fight" || stage.phase === "advance") &&
    !state.fighters.some(isLivingPlayer)
  ) {
    enterPhase(state, "failed");
    return;
  }

  switch (stage.phase) {
    case "intro":
      if (stage.phaseTicks >= def.introTicks) startWave(state, def);
      break;
    case "fight":
      spawnFromQueue(state, def);
      if (stage.queue.length === 0 && !state.fighters.some(isLivingEnemy)) {
        waveCleared(state, def);
      }
      break;
    case "advance":
      scrollTowardNextWave(state, def);
      break;
    case "failed":
      if (stage.phaseTicks >= STAGE_RESTART_TICKS) restartWave(state, def);
      break;
    case "won":
      break;
  }
}

function enterPhase(state: GameState, phase: StagePhase): void {
  state.stage!.phase = phase;
  state.stage!.phaseTicks = 0;
}

/** Count floor time for dead fighters; remove enemies that have lain long enough. */
function updateKnockedOut(state: GameState): void {
  let expired = false;
  for (const f of state.fighters) {
    if (f.alive) continue;
    if (f.koTicks > 0 || isGrounded(f)) f.koTicks++;
    if (f.team === ENEMY_TEAM && f.koTicks > ENEMY_REMOVE_KO_TICKS) expired = true;
  }
  // Own pass, never while iterating. Dead players stay where they fell.
  if (expired) {
    state.fighters = state.fighters.filter(
      (f) => !(f.team === ENEMY_TEAM && !f.alive && f.koTicks > ENEMY_REMOVE_KO_TICKS),
    );
  }
}

function startWave(state: GameState, def: StageDef): void {
  const stage = state.stage!;
  enterPhase(state, "fight");
  stage.scrollX = def.waves[stage.waveIndex].lockX;
  stage.queue = buildWaveQueue(def, stage.waveIndex, stage.players.length);
  spawnFromQueue(state, def);
}

function spawnFromQueue(state: GameState, def: StageDef): void {
  const stage = state.stage!;
  const cap = maxAliveEnemies(def, stage.players.length);
  let alive = state.fighters.filter(isLivingEnemy).length;
  while (alive < cap && stage.queue.length > 0) {
    spawnEnemy(state, def, stage.queue.shift()!);
    alive++;
  }
}

function spawnEnemy(state: GameState, def: StageDef, e: QueuedEnemy): void {
  const stage = state.stage!;
  const character = state.characters[e.characterId];
  if (!character) throw new Error(`Stage enemy has unknown character id: ${e.characterId}`);
  let x =
    e.side === "right"
      ? stage.scrollX + def.viewWidth - ENEMY_SPAWN_INSET
      : stage.scrollX + ENEMY_SPAWN_INSET;
  x = Math.max(ARENA.xMin, Math.min(ARENA.xMax, x));
  const facing: Facing = x < stage.scrollX + def.viewWidth / 2 ? 1 : -1;
  const f = createFighter(
    {
      id: stage.nextEnemyId++,
      characterId: e.characterId,
      x,
      depth: e.depth,
      facing,
      team: ENEMY_TEAM,
      healthScale: e.healthScale,
    },
    character,
  );
  f.invulnTicks = ENEMY_SPAWN_INVULN_TICKS;
  state.fighters.push(f);
}

function waveCleared(state: GameState, def: StageDef): void {
  const stage = state.stage!;
  if (stage.waveIndex >= def.waves.length - 1) {
    enterPhase(state, "won");
    return;
  }
  for (const f of state.fighters) {
    if (isLivingPlayer(f)) f.health = Math.min(f.maxHealth, f.health + def.healBetweenWaves);
  }
  stage.waveIndex++;
  enterPhase(state, "advance");
  // A wave locked where the screen already is starts at once.
  scrollTowardNextWave(state, def);
}

/** The screen follows the front-most living player, never left, up to lockX. */
function scrollTowardNextWave(state: GameState, def: StageDef): void {
  const stage = state.stage!;
  const lockX = def.waves[stage.waveIndex].lockX;
  let front = -Infinity;
  for (const f of state.fighters) if (isLivingPlayer(f) && f.x > front) front = f.x;
  const next = Math.min(stage.scrollX + SCROLL_MAX_SPEED, front - SCROLL_LEAD, lockX);
  if (next > stage.scrollX) stage.scrollX = next;
  if (stage.scrollX >= lockX) startWave(state, def);
}

/**
 * After "LEVEL FAILED": every enemy goes, every player (knocked out in this
 * wave or an earlier one) is back at the left of the current screen with full
 * health, MP and guard, and the current wave starts over.
 */
function restartWave(state: GameState, def: StageDef): void {
  const stage = state.stage!;
  state.fighters = stagePlayerSpawns(stage.players, stage.scrollX).map((s) =>
    createFighter(s, state.characters[s.characterId]),
  );
  stage.queue = [];
  if (stage.scrollX >= def.waves[stage.waveIndex].lockX) {
    startWave(state, def);
  } else {
    enterPhase(state, "advance");
  }
}
