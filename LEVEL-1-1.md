# LEVEL-1-1.md — Stage Mode design: "Level 1-1: Morning Assembly"

**Status: DESIGN APPROVED (Galvin, 2026-07-10) — NOT YET BUILT.**
This document is the implementation spec. It is written to be self-contained:
an implementing session should be able to build the whole feature from this
file plus CLAUDE.md / CHARACTERS.md, without any other context.

## What it is

A simple LF2-style beat-em-up stage: 1-2 players (co-op, both keyboard
layouts) walk right through the Raffles Institution arena and fight waves of
generic baddies — **students in the all-white RI uniform** — capped by a
**teacher mini-boss**. First stage mode in the game; keep it minimal.

- Co-op up to 2 players (the engine is N-player; do not hardcode 2).
- Versus mode is untouched. Story Mode is a new parallel flow from the menu.

## NON-NEGOTIABLE architecture rules (read before coding)

These follow from CLAUDE.md's constraints. Violating them breaks determinism
and the future-online door:

1. **Enemy AI produces `InputState`s, nothing else.** An AI-controlled fighter
   is an ordinary fighter whose per-tick input comes from an AI controller
   instead of a keyboard. The AI is a **pure, deterministic function**
   `(state, fighterId) → InputState`. No wall clock, no `Math.random`.
   For randomness, hash `(state.tick, fighterId)` — do NOT consume `state.rng`
   from outside `step()`.
2. **Wave spawning happens inside `step()`**, driven by stage data + current
   state (tick, enemies alive, camera gate). Nothing outside the input map may
   mutate game state.
3. **Stages are DATA, not code** — same philosophy as characters. A stage is a
   JSON file (`src/sim/stages/level-1-1.json`); the engine reads it. Adding
   level 1-2 later must require zero engine changes.
4. Enemies are ordinary `CharacterDef`s (`ri-student.json`, `ri-prefect.json`,
   `ri-teacher.json`). No enemy-specific engine branches.

## Engine additions required (small, listed exhaustively)

1. **`team` field on `Fighter`** (number; players = 0, enemies = 1).
   `resolveHits` skips attacker/victim pairs on the same team. Versus mode
   spawns everyone on distinct teams (or all on team -1 meaning free-for-all —
   implementer's choice, but versus behavior must not change).
2. **Mid-round spawning**: `step()` consults the active stage script and
   appends fighters when a wave triggers. Fighter ids for enemies start at
   1000+ to never collide with player ids (players: 0-99, gamepads 100+).
3. **AI controller** (`src/sim/ai.ts`): deterministic brain per enemy type
   (see AI section). The client game loop calls it to fill the input map for
   every fighter whose id is an enemy id; headless tests can do the same.
4. **Stage state on `GameState`**: optional `stage` object holding
   `{ scriptId, waveIndex, phase: "fighting" | "walkOn" | "cleared" | "failed" | "won" }`.
   `updateRoundFlow` is bypassed in stage mode (players losing ≠ round over;
   see Fail/Win rules).
5. **Camera gate**: in stage mode the camera follows players but clamps to a
   per-wave `cameraMax`. When a wave is cleared, show a "GO →" indicator
   (renderer-only); the next wave triggers when any living player crosses the
   wave's `triggerX`.
6. **Menu**: main menu gains a "Story Mode" button → existing character select
   (players pick any bro) → straight into the stage (arena is fixed by the
   stage script; skip arena select).

## Stage script schema (`src/sim/stages/level-1-1.json`)

```jsonc
{
  "id": "level-1-1",
  "name": "Level 1-1: Morning Assembly",
  "arena": "raffles-institution",
  "playerSpawnX": 120,
  "healBetweenWaves": 80,        // HP restored to living players on wave clear
  "waves": [
    { "triggerX": 200,  "cameraMax": 600,  "enemies": [
        { "characterId": "ri-student", "x": 520,  "depth": 80  },
        { "characterId": "ri-student", "x": 560,  "depth": 140 } ] },
    { "triggerX": 640,  "cameraMax": 1000, "enemies": [
        { "characterId": "ri-student", "x": 950,  "depth": 60  },
        { "characterId": "ri-student", "x": 990,  "depth": 120 },
        { "characterId": "ri-student", "x": 1030, "depth": 170 } ] },
    { "triggerX": 1060, "cameraMax": 1400, "enemies": [
        { "characterId": "ri-student", "x": 1340, "depth": 70  },
        { "characterId": "ri-student", "x": 1380, "depth": 150 },
        { "characterId": "ri-prefect", "x": 1420, "depth": 110 } ] },
    { "triggerX": 1460, "cameraMax": 1680, "enemies": [
        { "characterId": "ri-teacher", "x": 1600, "depth": 100 },
        { "characterId": "ri-student", "x": 1560, "depth": 50  },
        { "characterId": "ri-student", "x": 1640, "depth": 160 } ] }
  ]
}
```

**Co-op scaling:** when 2 players join, add one extra `ri-student` per wave
(spawn 40px behind the last listed enemy). Data stays as authored; scaling is
a rule, not extra JSON.

**Concurrency cap:** max 4 enemies alive at once. If a wave lists more than
fits, the surplus spawns as slots free up (deterministic order).

## Enemy roster (3 new character JSONs)

All follow the existing character schema and the 96x148 row-sheet contract
(SPRITE_PRODUCTION.md). Until sheets exist they render as colored placeholder
boxes — that is acceptable for the first playable build.

| | ri-student | ri-prefect | ri-teacher |
| --- | --- | --- | --- |
| Role | grunt | elite grunt | mini-boss |
| maxHealth | 60 | 120 | 320 |
| walkSpeedX | 3.0 | 3.6 | 2.6 |
| Moves | punch1, punch2 only | full 3-punch combo + dash-jump | heavy punch (12 dmg, knockdown) + one special |
| Special | none | none | "Detention Slip" — block+forward+attack, mid-range paper throw, 14 dmg, long hitstun |
| Placeholder color | white (`#f0f0f0`) | white + red tint (`#f0d0d0`) | dark green (`#2f5d3a`) |

Damage reference: students hit for 4-5 (below the punch scale) so a co-op pair
can wade through crowds; the teacher hits for 12-15 with knockdown.

**Art brief (for the sprite pipeline, later):** teenage students in the
all-white Raffles Institution uniform (short-sleeve white shirt, white
trousers, black shoes, school crest on pocket); prefect adds a tie and badge;
teacher is an adult in office wear (tucked shirt, lanyard, holding a file).
Same 21-row sheet layout as every existing fighter.

## AI brains (deterministic, per type)

State machine evaluated per tick; all thresholds in ticks/sim units.
Pseudo-randomness = `hash(state.tick ^ fighterId * 2654435761) % 100`.

- **Student**: pick nearest living player. If |dx| > 60: walk toward them
  (also close depth to within 12). If in range: 60% punch, 20% block for
  20-40 ticks, 20% idle. After landing a 2-hit string, back off for 30 ticks.
  Never runs, never jumps.
- **Prefect**: as student, but closes distance with run when |dx| > 220,
  uses the full 3-punch combo, and blocks 35% of the time when the target is
  mid-attack.
- **Teacher**: slow approach; prefers heavy punch at range 70; fires
  Detention Slip when |dx| between 150-260 (cooldown 180 ticks); blocks 50%
  of the time while a player is attacking within 100 units; never retreats.

Global AI rules: AI never reads anything but `GameState`; AI inputs go through
the same command buffer/special system as humans (the teacher literally inputs
block→forward→punch).

## Fail / win flow

- A KO'd **enemy** stays down 60 ticks then despawns (removed from
  `state.fighters` inside `step()` — deterministic).
- A KO'd **player** stays down. If ALL players are KO'd → `stage.phase =
  "failed"` → "LEVEL FAILED" banner → retry restarts the **current wave** with
  full HP (friendlier than restarting the level).
- Clearing wave 4 → `stage.phase = "won"` → "LEVEL CLEAR" banner → return to
  main menu after 5 seconds.
- No lives, no score, no items in v1 (items remain on the do-not-build list).

## Acceptance criteria (the implementing session must verify these)

1. Headless determinism test: same seed + same scripted player inputs through
   the whole stage ⇒ byte-identical final state (extend the existing pattern
   in `test/determinism.test.ts`).
2. Headless playthrough test: a scripted player clears wave 1; enemies spawn,
   fight back, die, despawn; wave 2 triggers on crossing `triggerX`.
3. Versus mode is bit-for-bit unaffected (existing 47 tests still pass).
4. Players cannot damage each other in stage mode (team check).
5. In-browser: Story Mode reachable from menu, playable with both keyboard
   layouts simultaneously, placeholder enemies visible, GO→ indicator shows
   between waves.

## Explicitly out of scope for v1

Items/pickups, throws/grabs, more stages, difficulty settings, score, enemy
specials beyond the teacher's one move, gamepad support (tracked separately in
HANDOFF.md), any online play.
