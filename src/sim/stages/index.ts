/**
 * Stage registry (LEVEL-1-1.md "Stage script"). A stage is a JSON file next to
 * this one; adding a level means adding a file and one line below, no engine
 * changes. Stage scripts are static data: GameState only stores the id.
 */

import level11 from "./level-1-1.json";

export interface StageEnemyDef {
  characterId: string;
  /** screen side it appears on */
  side: "left" | "right";
  depth: number;
  /** health multiplier added per player beyond the first (teacher: 0.5) */
  healthPerExtraPlayer?: number;
}

export interface StageWaveDef {
  /** screen left edge (world x) where this wave's fight happens */
  lockX: number;
  enemies: StageEnemyDef[];
}

export interface StageDef {
  id: string;
  name: string;
  /** arena backdrop id, renderer-only */
  arena: string;
  /** screen width in world units (the sim never reads the canvas) */
  viewWidth: number;
  /** ticks of title banner before wave 1 */
  introTicks: number;
  /** HP restored to living players when a wave (not the last) is cleared */
  healBetweenWaves: number;
  /** enemies alive at once = min(cap, base + perPlayer x players) */
  maxAlive: { base: number; perPlayer: number; cap: number };
  /** read by the enemy brain (task S5), not by the stage flow */
  maxAttackersPerPlayer: number;
  /** extra enemies added to EVERY wave per player beyond the first */
  extraPerPlayer: { characterId: string; count: number };
  waves: StageWaveDef[];
}

export const STAGES: Record<string, StageDef> = {
  [level11.id]: level11 as unknown as StageDef,
};

export function getStage(id: string): StageDef {
  const s = STAGES[id];
  if (!s) throw new Error(`Unknown stage id: ${id}`);
  return s;
}
