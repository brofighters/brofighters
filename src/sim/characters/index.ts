/**
 * Character registry. Each fighter is a data file (JSON) + a sprite sheet;
 * registering one here is the only "wiring" step — no engine changes. To add a
 * friend, drop a `<name>.json` next to this file and import it below.
 */

import type { CharacterDef } from "./types";
import brawler from "./brawler.json";
import radioYap from "./radio-yap.json";
import gastroSian from "./gastro-sian.json";
import bin from "./bin.json";
import lawyerVd from "./lawyer-vd.json";
import lossy from "./lossy.json";
import lewd from "./lewd.json";
import yao from "./yao.json";
import popeBenedictMax from "./pope-benedict-max.json";
import dentistIvan from "./dentist-ivan.json";
import allInBay from "./all-in-bay.json";
import riStudent from "./ri-student.json";
import riPrefect from "./ri-prefect.json";
import riTeacher from "./ri-teacher.json";

// JSON imports widen tuples (e.g. spriteRect) to number[]; the data is authored
// to match CharacterDef, so cast through unknown.
export const CHARACTERS: Record<string, CharacterDef> = {
  [brawler.id]: brawler as unknown as CharacterDef,
  [radioYap.id]: radioYap as unknown as CharacterDef,
  [gastroSian.id]: gastroSian as unknown as CharacterDef,
  [bin.id]: bin as unknown as CharacterDef,
  [lawyerVd.id]: lawyerVd as unknown as CharacterDef,
  [lossy.id]: lossy as unknown as CharacterDef,
  [lewd.id]: lewd as unknown as CharacterDef,
  [yao.id]: yao as unknown as CharacterDef,
  [popeBenedictMax.id]: popeBenedictMax as unknown as CharacterDef,
  [dentistIvan.id]: dentistIvan as unknown as CharacterDef,
  [allInBay.id]: allInBay as unknown as CharacterDef,
};

/**
 * The playable bros only. Feeds character select, the Move List, the online
 * lobby and the server's character check, so enemies must never be in it.
 */
export const CHARACTER_LIST: CharacterDef[] = Object.values(CHARACTERS);

/** Story-mode baddies (LEVEL-1-1.md "Enemy roster"). Not playable. */
export const ENEMIES: Record<string, CharacterDef> = {
  [riStudent.id]: riStudent as unknown as CharacterDef,
  [riPrefect.id]: riPrefect as unknown as CharacterDef,
  [riTeacher.id]: riTeacher as unknown as CharacterDef,
};

/** Bros + enemies: what a story-mode GameState's `characters` holds. */
export const ALL_CHARACTERS: Record<string, CharacterDef> = { ...CHARACTERS, ...ENEMIES };

export function getCharacter(id: string): CharacterDef {
  const c = CHARACTERS[id];
  if (!c) throw new Error(`Unknown character id: ${id}`);
  return c;
}
