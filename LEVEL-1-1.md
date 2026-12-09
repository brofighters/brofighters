# LEVEL-1-1.md — Stage Mode design: "Level 1-1: Morning Assembly"

**Status: DESIGN APPROVED (Galvin, 2026-07-10), REWRITTEN 2026-12-08 to match
today's game. BUILD IN PROGRESS: S1-S5 done (engine flow in `src/sim/stage.ts`,
screen + menus, enemy brain in `src/sim/ai.ts`, all 2026-12-09). Playable on one
PC with baddies that fight back; numbers untuned until S6.** The build is split into tasks S1-S8 in TASKS.md.
This file is the implementation spec and the source of truth for stage mode.
If a later instruction contradicts it, ask which wins, then update this file.

Read with: CLAUDE.md (architecture rules), CHARACTERS.md (character data),
BALANCING.md (pace rules), ONLINE.md (network model).

## What it is

A simple LF2-style beat-em-up stage: friends on the same team walk right
through the Raffles Institution arena and fight four waves of baddies —
**students in the RI uniform (boys and girls)**, a **prefect**, then a **teacher
mini-boss**. First stage mode in the game; keep it minimal. Menu name:
**Story Mode**. Versus mode stays as it is.

## Product decisions (Galvin's)

| Decision | Value | Date |
|---|---|---|
| Fail rule | Everyone knocked out = "LEVEL FAILED", then the **current wave** restarts with everyone back at full health (not the whole level). | 2026-07-10 |
| Bros hurting each other | No. Players are one team and cannot hit each other in story mode. | 2026-07-10 |
| Enemy art | Coloured placeholder boxes are fine for the first playable build. | 2026-07-10 |
| Online co-op | **In the first version.** Friends join from their own PC or phone with a room code, same as versus. Built last, after the one-screen version feels good. | 2026-12-08 |
| How many players | **The whole room, up to 8** online. One PC: 1 or 2 on the keyboard. More players = more baddies. | 2026-12-08 |
| Knocked-out friend | **Out until the level ends.** They do not come back when a wave is cleared. | 2026-12-08 |
| Wave restart | When everyone is knocked out and the wave restarts, **everybody comes back** at full health, including friends knocked out in an earlier wave. | 2026-12-08 (Galvin confirmed) |
| Crowd hits | **One swing hits everyone it touches, in versus too.** This is a game-wide combat rule now (CLAUDE.md "Combat feel rules"), not a story-mode special case. | 2026-12-08 |

No lives, no score, no items in v1.

## Architecture rules (read before coding)

These follow from CLAUDE.md's constraints. Breaking them breaks online play.

1. **The enemy brain's only output is an `InputState`.** An AI fighter is an
   ordinary fighter whose buttons come from a brain instead of a keyboard. It
   goes through the same `updateFighter` path: same command buffer, same
   specials, same MP, same guard meter, same recovery.
2. **The brain runs INSIDE `step()`.** For every fighter that is AI-controlled
   and has no entry in the input map, `step()` calls the brain
   (`src/sim/ai.ts`) to get that tick's buttons. The brain is a pure function
   `think(state, fighter) -> { input, memory }`: it reads state, mutates
   nothing, and only `step()` stores the returned memory on the fighter.
   Why inside: the couch loop, the room server, the client's confirmed copy
   and the client's prediction all advance the game through `step()`, so the
   AI runs identically everywhere with no extra call sites and no network
   messages. (The July version had the client loop call the AI. That was
   written before online play existed and would need four call sites.)
   An explicit input-map entry for an AI fighter wins over the brain, so tests
   can script an enemy.
3. **Randomness comes from `state.rng`** (`nextInt` in `src/sim/prng.ts`),
   consumed only inside `step()`. No `Math.random`, no clock, no hashing the
   tick number.
4. **Wave spawning, scrolling, fail/win and despawning all happen inside
   `step()`**, driven by stage data + current state.
5. **Stages are DATA.** A stage is a JSON file in `src/sim/stages/`; adding
   level 1-2 later must need zero engine changes.
6. **Enemies are DATA.** Ordinary `CharacterDef` JSON files plus an `ai`
   parameter block. One brain reads the parameters; no per-enemy code.
7. **Everything stage mode adds to the match lives in `GameState`** and is
   plain JSON, so it survives `toWire` / `fromWire` (`src/net/netplay.ts`).
   Static definitions (characters, stage script) are looked up by id and are
   never sent over the network.
8. **Versus must not change** when `state.stage` is absent, apart from the
   crowd-hit rule (task S1), which is a deliberate game-wide change.

## Engine additions (exhaustive)

File references are to the code as of 2026-12-08.

1. **Crowd hits (game-wide, task S1).** `resolveHits` in `src/sim/step.ts`
   stops at the first victim (`break` after the first hit) and `Fighter.
   hasHitThisAttack` is one flag. Replace with a per-swing list of victim ids:
   a swing hits every fighter its hitbox touches, each victim at most once per
   swing. Attacker hitstop is applied once per tick, the +3 MP for a landed
   normal punch once per swing. With exactly one possible victim the result
   must be identical to today.
2. **`team` on `Fighter`.** Players in story mode = 0, enemies = 1, versus
   fighters = -1 (no team). `resolveHits` skips a pair only when both teams
   are equal and >= 0.
3. **`maxHealth` on `Fighter`**, set at spawn (character's `maxHealth` or
   `MAX_HEALTH`, times any stage scaling). The HUD reads it instead of the
   character file. Needed for boss health that grows with player count.
4. **Enemy registry.** `src/sim/characters/index.ts` gains `ENEMIES` and
   `ALL_CHARACTERS` (bros + enemies). `CHARACTERS` / `CHARACTER_LIST` stay the
   11 playable bros: those feed character select, the Move List, the online
   lobby and the server's `validCharacter`, and enemies must not appear there.
   Story-mode states and `fromWire` use `ALL_CHARACTERS`.
5. **Stage state on `GameState`:** optional `stage` object:
   `{ id, waveIndex, phase, phaseTicks, scrollX, queue, nextEnemyId, players }`
   with `phase: "intro" | "fight" | "advance" | "failed" | "won"`.
   `state.phase` stays `"fighting"` for the whole stage and `updateRoundFlow`
   is skipped when `state.stage` exists. Stage scripts are looked up from a
   registry (`src/sim/stages/index.ts`) by `stage.id`. A new
   `createStageState(stageId, players, seed)` builds the starting state;
   `resetRound` is never used in story mode (it zeroes the tick).
6. **Scrolling screen with walls (replaces the July "camera gate").**
   `stage.scrollX` is the left edge of the screen in world units and lives in
   the sim, because it decides where players may stand. Living players are
   clamped to `[scrollX + 40, scrollX + viewWidth - 40]`; enemies and
   knocked-out bodies are only clamped to the arena. In phase `advance`,
   `scrollX` follows the front-most living player (target = their x - 400),
   never moves left, moves at most 6 per tick, and stops at the next wave's
   `lockX`. Reaching `lockX` starts that wave (phase `fight`, screen locked).
   The renderer uses `stage.scrollX` as its camera in story mode; `cameraFor`
   in `src/main.ts` (centre of ALL fighters) stays for versus.
7. **Wave spawning.** When a wave starts, its enemy list (plus scaling) goes
   into `stage.queue`. Each tick, while fewer enemies are alive than the cap,
   the next queued enemy spawns: at the named screen side, **just inside the
   screen edge** (`scrollX + 60` or `scrollX + viewWidth - 60`, clamped to the
   arena), facing the screen centre, with `invulnTicks = 30` so it blinks in
   and can't be hit for half a second (the renderer already blinks on
   `invulnTicks`). *Changed in S3 (2026-12-09):* the July/December spec said
   60 **outside** the edge. A player's screen wall is 40 inside the edge and
   the longest punch reaches 94, so an enemy standing 60 outside could never
   be hit until it walks in, and enemies have no brain until S5 (S4's
   "standing students can be beaten up" would have been impossible).
   Spawn order: the wave's listed enemies first, then the extra per-player
   students, alternating right / left, at depths cycling 50, 150, 100, 75,
   125. Several enemies can spawn on the same tick (as many as the cap allows). Enemy ids come from `stage.nextEnemyId`, starting
   at 1000 and never reused (players: couch 0-1, gamepads 100+, touch 200,
   online seats 1-8).
8. **KO handling.** New `Fighter.koTicks` counts once a dead fighter is on the
   floor (1 on the landing tick; stays 0 in versus). A dead enemy is removed
   from `state.fighters` once it has lain there 90 ticks after landing, i.e.
   when `koTicks` passes 90 (in its own pass, not while iterating). A dead player stays in the list, lying
   where they fell, until the level ends or the wave restarts.
9. **AI brain** (`src/sim/ai.ts`) and `Fighter.ai` memory. See "Enemy brain".
10. **Renderer.** Story HUD, enemy health bars, banners, "GO" arrow,
    character-level placeholder colour. See "Screen".
11. **Menus.** Story Mode button, 1-or-2 player join screen. See "Menus".
12. **Online.** See "Online story mode".

## Stage script (`src/sim/stages/level-1-1.json`)

```jsonc
{
  "id": "level-1-1",
  "name": "Level 1-1: Morning Assembly",
  "arena": "raffles-institution",
  "viewWidth": 960,              // screen width in world units (sim never reads the canvas)
  "introTicks": 90,              // title banner before wave 1
  "healBetweenWaves": 80,        // HP restored to living players when a wave is cleared
  "maxAlive": { "base": 3, "perPlayer": 1, "cap": 8 },   // 1 player: 4 at once, 5+ players: 8
  "maxAttackersPerPlayer": 2,    // extra enemies hover instead of piling on
  "extraPerPlayer": { "characterId": "ri-student", "count": 1 },  // added to EVERY wave per player beyond the first
  "waves": [
    { "lockX": 0,   "enemies": [
        { "characterId": "ri-student", "side": "right", "depth": 60  },
        { "characterId": "ri-student", "side": "right", "depth": 140 } ] },
    { "lockX": 240, "enemies": [
        { "characterId": "ri-student", "side": "right", "depth": 60  },
        { "characterId": "ri-student", "side": "right", "depth": 120 },
        { "characterId": "ri-student", "side": "left",  "depth": 170 } ] },
    { "lockX": 480, "enemies": [
        { "characterId": "ri-student", "side": "left",  "depth": 70  },
        { "characterId": "ri-student", "side": "right", "depth": 150 },
        { "characterId": "ri-prefect", "side": "right", "depth": 110 } ] },
    { "lockX": 720, "enemies": [
        { "characterId": "ri-teacher", "side": "right", "depth": 100, "healthPerExtraPlayer": 0.5 },
        { "characterId": "ri-student", "side": "left",  "depth": 50  },
        { "characterId": "ri-student", "side": "left",  "depth": 160 } ] }
  ]
}
```

- The arena is 1680 wide and the screen is 960, so the screen can only scroll
  720 in total: four full-screen fights, about 1.3 s of walking between them.
  A longer stage needs per-stage arena bounds (not in v1).
- Player start: left third of the first screen, spread in x and depth so no
  two overlap, facing right.
- **Scaling:** every wave gets `extraPerPlayer.count` extra students per
  player beyond the first, alternating sides (8 players = 7 extra students per
  wave). The teacher's health is multiplied by `1 + 0.5 x (players - 1)`.
  `maxAlive` limits how many are on the field; the rest wait in the queue and
  spawn in listed order as slots free up.
- All numbers here are first-pass. Task S6 tunes them with Galvin.

## Enemy roster (3 new character JSONs)

Files: `src/sim/characters/ri-student.json`, `ri-prefect.json`,
`ri-teacher.json`. Start each from `brawler.json`'s frame map and trim.
`spriteSheet: null` and a character-level `placeholderColor` until art exists.

| | ri-student | ri-prefect | ri-teacher |
| --- | --- | --- | --- |
| Role | grunt | elite grunt | mini-boss |
| maxHealth | 80 | 160 | 400 (+50% per extra player) |
| Walk x / depth | 2.2 / 1.6 | 2.6 / 1.8 | 1.9 / 1.4 |
| Run | none | 4.2 | none |
| Moves | punch1, punch2 | punch1, punch2, punch3 | heavy punch + one special |
| Damage | 6, 7 | 6, 7, 12 | heavy punch 14 (knockdown); special 18 |
| Punch wind-up | 10 ticks | 7 ticks | 16 ticks |
| Recovery after last hit | 14 ticks | bro timings | 30 ticks |
| Special | none | none | "Detention Slip" |
| Jump / dash-jump | no | no | no |
| Placeholder colour | `#f0f0f0` | `#f0d0d0` | `#2f5d3a` |

Why these differ from July: bros now walk at 3.0 (they walked 4.2 when the
July table said students walk 3.0), so enemies are slowed to stay slower than
the players. Bros have 500 health, so July's 4-5 damage per student hit meant
a player could take 100+ hits and the level could not really be failed;
enemies now hit on the bros' own scale (bro punches are 6 / 7 / 12). Enemy
wind-ups are longer than a bro's 5 ticks so a crowd's attacks can be read
(CLAUDE.md "Commitment").

**Detention Slip** (teacher): input `block, forward, punch`, `mpCost: 40`,
20 ticks of wind-up, one hit of 18 damage with 30 ticks of hitstun and no
knockdown, 30+ ticks of recovery (BALANCING.md rule: at least 14 wind-up and
30 recovery). The engine has **no projectiles**: every "thrown" special in the
game is a hitbox that appears in front of the fighter for a few ticks. So the
slip is a long, thin hitbox reaching roughly 140-260 in front of the teacher.
Its MP cost is its cooldown: MP refills 5 per second, so the teacher can fire
twice early, then about once every 8 s.

Enemies have MP and a guard meter like everyone (blocked hits drain their
guard; breaking it stuns them 45 ticks). No engine change needed for either.

**The RI uniform (from Galvin's reference photo, 2026-12-09):**

| | Boys | Girls |
| --- | --- | --- |
| Top | short-sleeve white shirt, collar, tucked in, small dark-green crest on the left chest | same shirt |
| Bottom | white trousers, black belt with a silver buckle | dark-green pleated skirt, knee length |
| Shoes | white sneakers | white socks, black shoes |

Both kinds of student are baddies, and so are both kinds of prefect. The prefect
wears the same uniform plus a dark-green tie and a gold badge.

**Enemy sprites as built (2026-12-09):** Galvin generated 5 sheets from the
prompts in RI-ENEMY-ART.md (boy/girl student, boy/girl prefect, teacher),
saved in `art/ri-student/`, `art/ri-prefect/`, `art/ri-teacher/`.
`scripts/pack_ri_sprites.py` cuts them (grid slot -> frame id map at the top
of the script) into `public/sprites/ri-{student,prefect}[-girl]-row-sheet.png`
and `ri-teacher-row-sheet.png` and writes the spriteRects. Idle heights: student
106 px, prefect 110, teacher 116 (bros 112). A character's `spriteVariants`
lists extra sheets with the SAME spriteRects (the packer gives every look of a
character one shared cell layout); the renderer picks one by fighter id
(`id % (1 + variants)`), so boys and girls alternate as they spawn. Looks only:
the sim never reads it. (A first, code-drawn version the same day was replaced
by this art.)

**Original art plan (task S8, later):** teenage students in the
Institution uniform above; teacher is an adult
in office wear (tucked shirt, lanyard, holding a file). Sheets follow the
current pipeline, not the old 96x148 grid: original art in `art/<id>/`, a pose
map in `scripts/sprite_manifests/<id>.json`, packed by
`scripts/rebuild_sprites.py`, checked by `scripts/measure_sprites.py` (one
scale per character, feet on row 139). See SPRITE_FIXES.md "How the rebuild
works". `src/main.ts` only loads sheets for `CHARACTER_LIST` today; it must
also load enemy sheets.

## Enemy brain (`src/sim/ai.ts`)

One brain, driven by an `ai` block in the enemy's JSON (new optional field on
`CharacterDef`; a fighter spawned from a character that has it is
AI-controlled). Parameters (tuned in task S6, 2026-12-09):

| Parameter | student | prefect | teacher | Meaning |
| --- | --- | --- | --- | --- |
| `thinkTicks` | 22 | 18 | 20 | re-decide every N ticks (offset by id so they don't all think on the same tick) |
| `attackRangeX` / `attackRangeDepth` | 70 / 22 | 70 / 22 | 75 / 24 | close enough to punch |
| `attackChance` | 75 | 65 | 70 | % per decision when in range |
| `blockChance` | 20 | 15 | 10 | % per decision when in range (holds block 20-40 ticks) |
| `comboHits` | 2 | 3 | 1 | how many punches of its chain it presses |
| `retreatTicks` | 24 | 20 | 0 | backs off this long after finishing a string |
| `runRangeX` | 0 | 220 | 0 | runs when further than this (0 = never) |
| `reactBlockChance` | 0 | 35 | 50 | % to block when its target starts an attack within 100 |
| `specialRangeX` | none | none | [150, 260] | fires its special in this band when MP allows |

Behaviour: pick the nearest living fighter on another team (x distance + 2 x
depth distance), re-picked every decision. Too far: walk toward a "slot" next
to the target. In range: roll attack / block / wait from the percentages.
Never jumps. Memory (`Fighter.ai`: current plan, ticks left on it, target id,
slot, combo step) is written only by `step()`.

Engine facts the brain must respect (all checked in `src/sim/step.ts`):

- **No auto-facing.** A fighter faces the last left/right it pressed, and only
  in a free-control state. To hit someone behind it, the brain taps toward
  them first.
- **Buttons act on the press, not the hold.** Attack and specials need the
  button released on the previous tick. Never hold Attack. The next combo hit
  must be pressed again inside the previous hit's cancel window.
- **Specials are taps in strict order within 30 ticks, and same-tick presses
  count in order.** So the teacher fires Detention Slip by pressing nothing
  for one tick, then block + forward-direction + punch all on one tick, while
  grounded, in a free-control state, already facing the target, with 40+ MP.
  "Forward" is judged against the facing it had before that tick.
- **Run** = tap a direction twice within 15 ticks, then hold.
- **Fighters do not push each other.** Without slots every enemy would stand
  on the same spot. Each enemy takes a slot around its target (alternating
  sides, staggered in x and depth). At most `maxAttackersPerPlayer` enemies
  attack one player at a time; the rest hover 120-160 away.
- A target that is knocked down or blinking (`invulnTicks > 0`) cannot be
  hit: hover, don't swing.
- While the enemy's own spawn blink runs, it only walks in.

### As built (task S5, 2026-12-09)

`think(state, fighter)` returns `{ input, memory, rngSeed }`. It rolls dice on a
private copy of the seed and `step()` stores the new seed, so the function
itself changes nothing. `step()` has one call site; brains think in fighter-list
order, each seeing the memories already stored that tick (so two enemies never
claim the same slot). Choices the spec above left open:

- **Sides.** Of the enemies holding an attack slot on one player, the one with
  the lowest id (the "leader") fights from whichever side it is already on; the
  next takes the opposite side. An enemy whose spot is on the far side walks
  ROUND the player (40 up or down the field), never through, and does not swing
  on the way. Found in the live game: without this the second attacker stopped
  on top of the first.
- **Decisions** happen on ticks where `(tick + id x 5) % thinkTicks == 0`. In
  range and facing: one roll, attack / block / wait. In range but not facing:
  the roll waits while it taps to turn.
- **Combo presses** go in on the recovery frame of the previous hit (never on
  its active frame), and stop if the target has become unhittable.
- **Detention Slip** is rolled against `attackChance` at a decision inside the
  band, with depth within `attackRangeDepth`, facing the player, MP >= cost. One
  tick with the buttons up, then block + forward + attack together; if the
  player has left the band by then it is called off. Only an attack-slot holder
  fires it.
- **Reactive block** also needs the target within 40 in depth.
- **Target stickiness.** It only switches target when another player is nearer
  by more than 40 (x distance + 2 x depth distance); otherwise two players
  standing together made it flip back and forth.
- **Target down or blinking:** attackers step back to 110 away, then come in
  again.
- **Hover spots:** 120 / 140 / 160 away, alternating sides, depth offsets
  +40 / -40 / +75 / -75 / 0. If another enemy is already standing on a spot,
  the higher id stands 14-36 up or down the field from it.
- **Stays on screen.** In story mode an enemy never chooses to walk further
  than 24 inside the screen edges, so one knocked off-screen walks back in. A
  spot with no room (player against a wall) moves to the player's other side.
- **Accidental special guard.** It will not press a plain Attack on a tick
  where its own recent taps would turn that into the special.
- **Memory** (`Fighter.ai`, plain JSON): `plan`, `planTicks`, `targetId`,
  `slot`, `comboStep`, plus `settled` (standing on its spot), `nudge` (depth
  offset when its spot is taken), `pending` (a decision is waiting for it to
  face the player), `seenTargetState` (to notice the moment an attack starts).
  **S7 must add `ai` to `WireState` / `toWire` / `fromWire`**, or a late joiner's
  enemies forget what they were doing.
- **F1 labels** (plan > target id): `enter`, `approach`, `wait`, `hover`,
  `attack`, `special`, `block`, `retreat`, `stunned`, `idle`, `ko`.

Tuning constants that are not in the JSON live at the top of `src/sim/ai.ts`.

First bot numbers (untuned, `test/helpers/bot.ts`, seeds 1-3): one plain bot
clears in 83-92 s losing 234-289 health; two bots clear in 45-52 s losing
50-160 each; an idle player is knocked out after about 63 s. S6's targets
(2-4 minute solo clear, idle player fails within about 40 s) were not met:
S6 tuned them (below).

### Tuning (task S6, 2026-12-09) — final numbers

Changed from the first pass (data only): student health 60 -> 80, student
damage 5/6 -> 6/7, student `attackChance` 60 -> 75, `thinkTicks` 24 -> 22,
`retreatTicks` 30 -> 24; prefect health 120 -> 160; teacher health
320 -> 400 (so 600 with 2 players, 1800 with 8). The stage script
(`level-1-1.json`) is unchanged.

Bot report after (seeds 1-6, `test/helpers/bot.ts`): one plain bot clears in
98-110 s and ends with about 60% health (lost ~385 over the level, healing
included); a blocking bot takes 109-131 s; two bots clear in 56-68 s and wave
1 costs each about 5% health (not swamped); an idle player is knocked out in
41-49 s. 0 stuck runs in 80 (1 and 2 bots, seeds 1-40). A human aims worse
than the bot, so a solo clear lands around 2-3 minutes.

Two enemy-brain bugs found while tuning were fixed in `ai.ts` (commit
b2e8a95): an enemy on top of a wobbling player no longer flips sides every
tick (`AI_SIDE_DEADZONE`), and a new block never merges with the last one.

**Galvin's play-test verdict (2026-12-09):** "overall it kind of works". The
level is short next to Little Fighters 2, accepted for v1. His other wants
are engine features, not level problems; enemy sprites are task S8.

## Flow

- `intro` (`introTicks`): players can move; title banner; then wave 1 starts.
- `fight`: screen locked at the wave's `lockX`. The wave is cleared when its
  queue is empty and no enemy is alive.
- `phaseTicks` is 0 when a phase begins and 1 after its first tick; the intro
  ends on the tick `phaseTicks` reaches `introTicks` (wave 1 spawns on tick 90).
- If the last player and the last enemy go down on the same tick, the level
  counts as **failed** (the knock-out check runs before the wave-clear check).
- Wave cleared, more waves left: living players get `healBetweenWaves` (capped
  at max health), phase `advance`, "GO" arrow, screen scrolls with the players
  until the next `lockX`.
- **Failed:** every player is knocked out -> phase `failed`, "LEVEL FAILED"
  banner with a countdown. After 180 ticks the current wave restarts inside
  `step()`: all enemies removed, the wave re-queued, every player (including
  anyone knocked out in an earlier wave) back at the left of the current
  screen with full health, MP and guard. No button press needed, so it works
  the same online.
- **Won:** last wave cleared -> phase `won`, "LEVEL CLEAR" banner. `phaseTicks`
  counts up; at 300 (5 s) the couch game returns to the main menu and an
  online room returns to its lobby.
- A knocked-out player lies where they fell and is out until the level ends
  or the wave restarts. The screen may scroll past the body.
- Esc: same as versus (couch: back to the main menu; online: host ends it for
  everyone, others leave the room).

## Screen (renderer only; `src/render/renderer.ts` never writes state)

- Top HUD shows **players only** (health, MP, guard as today; a knocked-out
  player's bar reads "KO"). Today `drawHud` draws a bar for every fighter and
  labels unknown ids "P1000".
- Each enemy: a small health bar above its head. The teacher also gets its
  name.
- Camera = `stage.scrollX`.
- Placeholder enemies use their character's `placeholderColor` (today the
  renderer ignores that field and colours by player slot only).
- Banners: stage name (intro), "Wave 2 / 4" (small, top centre), blinking
  "GO ->" at the right edge during `advance`, "LEVEL FAILED - again in 3",
  "LEVEL CLEAR".

## Menus (`src/main.ts`)

- Main menu: new **Story Mode** button (hotkey S) under Start Game. *Built in S4.*
  The couch game returns to the menu 300 ticks after `won`
  (`STAGE_WON_RETURN_TICKS` in `src/render/renderer.ts`; S7 needs the same number
  on the room server). Each couch run uses a random seed (printed in the console
  and in `__broGame.stage().seed`).
- Story select: Player 1 picks a bro. Player 2's panel says "Press
  [P2's Attack key] to join" and toggles in or out. Today's character select
  always creates exactly two fighters, so solo play needs this. Confirm goes
  straight into the stage (no arena select; the stage names its arena).
- Phone, not in a room: the touch pad is the only player (no idle keyboard
  partner).
- Couch gamepads still do not join local matches (`ensureDefaultRoster` keeps
  the two keyboard layouts only). Separate known issue; not part of this build.
- Fight music plays as in versus.

## Online story mode (task S7)

Reuses the versus netcode unchanged in shape: the room server runs `step()`
at 60 frames/s, clients send button changes only and predict ahead. The AI
costs **no network messages** because every copy computes it inside `step()`;
the free-plan budget in ONLINE.md is unaffected.

- Lobby: host picks **Mode: Versus / Story** next to the arena. New client
  message `{ t: "mode", mode }` (host only); the lobby message carries `mode`.
  In Story the arena picker is hidden and Start reads "Start Story". Story can
  start with 1+ players (`MIN_PLAYERS_TO_START` stays 2 for versus).
- `MatchSetup` gains `mode` and `stageId`. `createMatch` builds a stage state
  for story (all seats on team 0); `advanceFrame` skips the versus round reset.
- `WireState` / `toWire` / `fromWire` must carry `stage`, and `fromWire` must
  use `ALL_CHARACTERS`. Today they list fields by hand and would silently drop
  stage progress on a late join or a "heal".
- Everyone in the room when the host starts is a player (up to 8). Someone
  who joins mid-level watches and is in the next one (existing rule). A player
  who leaves mid-level: their bro stands still (existing rule) and will get
  knocked out.
- The room ends the match by itself 300 ticks after `won`.
- Phones need nothing new: the touch pad is already just an input source.

## Debug (Galvin's Rule 2: self-diagnosing from day one)

- F1 overlay in story mode adds: stage phase, wave n/N, `scrollX`, enemies
  alive / queued, and each enemy's current plan + target above its head.
- `window.__broGame.stage()` returns the stage object (read-only copy, plus the
  run's `seed`) and `__broGame.fighters()` gains `team`, `depth` and the AI plan
  (shows "-" until S5). *Built in S4.*
- **Dev-server-only** `window.__broDev` (stripped from the production build):
  `setHealth(id, hp)`, `killEnemies()`, `killPlayers()`, `killFighter(id)`. They
  edit the running state directly, so a self-check can reach LEVEL CLEAR / LEVEL
  FAILED without playing the whole level.
- A headless bot in the tests plays the stage (walk right, punch what is in
  range) and reports waves cleared, time taken and health lost, so balance
  changes can be checked without a human. *Built in S5:* `test/helpers/bot.ts`
  (`runBots(players, seed, { blocks })`, `formatReport`). `npm test` prints the
  report for 1 and 2 bots under "BOT REPORT".

## Acceptance criteria

1. Determinism: same seed + same scripted player inputs through the whole
   stage, run twice, gives an identical `stateFingerprint`.
2. Versus: with `state.stage` absent, every test that existed before S2 still
   passes unchanged. (S1's crowd-hit change is covered by its own tests; with
   two fighters it changes nothing.)
3. Players cannot damage each other in story mode; enemies cannot damage each
   other; enemies and players can.
4. Headless playthrough: a bot player clears all four waves and reaches `won`;
   an idle player ends in `failed`, and the wave restarts with full health.
5. Scaling: 1, 2 and 8 players spawn the documented number of enemies and the
   alive cap is never exceeded.
6. In the browser: Story Mode from the menu, solo and two-on-one-keyboard,
   placeholder enemies visible and fighting back, "GO" arrow, fail and clear
   banners, back to the menu after the clear.
7. Online: 2+ browsers in one room play the stage together with 0 heals in
   the netplay test; a late joiner's copy matches the server.
8. A knocked-out player stays out until the level ends or the wave restarts.

## Out of scope for v1

Items/pickups, throws/grabs, more stages, stages longer than the arena,
difficulty settings, score, lives, enemy specials beyond the teacher's one,
projectiles, enemy jumping, couch gamepad support, reconnecting to an online
level after a dropped connection.

## What was wrong or stale in the 2026-07-10 version (fixed above)

Stale (the game changed underneath it):
- Said local only, 2 players, "any online play" out of scope. Online play and
  phone mode now exist; Galvin's 2026-12-08 decisions replace this.
- Had the client game loop call the AI. With online play that is four call
  sites; the AI now runs inside `step()`.
- Enemy speeds were set against a 4.2 bro walk; bros now walk 3.0.
- Ignored MP, guard meter and the wind-up / recovery rules (all added
  2026-12-07). The teacher's special had no MP cost and a "180-tick cooldown".
- "Existing 47 tests": there are 230.
- Pointed at the old 96x148 / 21-row sprite sheet contract; sheets are now
  built by `scripts/rebuild_sprites.py`.
- Player id ranges didn't know about touch (200) or online seats (1-8).

Wrong (would not have worked as written):
- "Pure function, no memory" AI, but behaviours that need memory (block for
  20-40 ticks, back off for 30, cooldowns).
- Randomness by `hash(tick ^ id * 2654435761) % 100`: not a real hash, and
  re-rolled every tick, so "60% punch" meant "punch within 3 ticks, always".
- The camera gate only limited the camera; nothing stopped players walking
  past it. Its `cameraMax` values (600-1680) could not be camera positions:
  the camera's maximum is 720.
- Enemy damage 4-5 against 500 health: the level could not be failed.
- Enemies as ordinary registered characters would have appeared in character
  select, the Move List and the online lobby.
- "Mid-range paper throw": there are no projectiles in the engine.
- Prefect listed a dash-jump its brain never used.
- "Existing character select" always makes two fighters: no solo play.

Missing:
- One swing only ever hits one fighter (crowds).
- HUD draws every fighter; camera centres on every fighter.
- No timer field for removing a dead enemy; no rule for who triggers the
  retry or the return to menu; no trigger for wave 1.
- Fighters don't push each other, so enemies stack on one spot.
- Scaling was defined for exactly 2 players.
- Where stage progress lives for the network copy (`WireState`).
- The renderer ignores `placeholderColor`.
- Any debug tooling.
