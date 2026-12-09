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
