/** Public surface of the headless simulation. The renderer/input layers import
 * only from here and never reach into render/DOM from inside the sim. */

export * from "./types";
export * from "./input";
export * from "./constants";
export { step } from "./step";
export {
  createGameState,
  createFighter,
  centeredVersusSpawns,
  defaultSpawns,
  resetRound,
  type SpawnConfig,
} from "./world";
export {
  ALL_CHARACTERS,
  CHARACTERS,
  CHARACTER_LIST,
  ENEMIES,
  getCharacter,
} from "./characters/index";
export type { AiParams, CharacterDef } from "./characters/types";
export {
  createStageState,
  stagePlayerSpawns,
  buildWaveQueue,
  maxAliveEnemies,
  PLAYER_TEAM,
  ENEMY_TEAM,
  SCREEN_WALL_MARGIN,
  SCROLL_LEAD,
  SCROLL_MAX_SPEED,
  ENEMY_SPAWN_INSET,
  ENEMY_SPAWN_INVULN_TICKS,
  ENEMY_REMOVE_KO_TICKS,
  STAGE_RESTART_TICKS,
  FIRST_ENEMY_ID,
} from "./stage";
export {
  STAGES,
  getStage,
  type StageDef,
  type StageEnemyDef,
  type StageWaveDef,
} from "./stages/index";
