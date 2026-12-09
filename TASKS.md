# TASKS.md — build task lists

Two lists. **Part 1** is the stage mode (story mode) build, planned 2026-12-08
and not started. **Part 2** is the 2026-12-07 review fix list, all done, kept
for reference.

---

# Part 1 — Stage mode build (Level 1-1)

Spec: **LEVEL-1-1.md** (rewritten 2026-12-08; it is the source of truth, this
list only splits the work). Galvin's decisions are in its "Product decisions"
table: online co-op in v1, whole room up to 8, knocked-out friends stay out
until the level ends, one swing hits everyone it touches (versus too).

Eight tasks, each run in its own session. Prompt to paste for each:

> Do Task S1 in TASKS.md. Read CLAUDE.md, HANDOFF.md (top entry) and
> LEVEL-1-1.md first.

## Run order (stage mode)

| # | Task | Model | Effort | Depends on | What Galvin sees after it |
|---|------|-------|--------|------------|---------------------------|
| S1 | Crowd hits: one swing hits everyone it touches | Opus 5.5 | medium | — | Versus: a punch into two fighters hurts both |
| S2 | Teams + the 3 enemy data files | Opus 5.5 | medium | S1 | Nothing yet (groundwork) |
| S3 | Stage flow in the engine (waves, scrolling, fail/win) | Opus 5.5 | high | S2 | Nothing yet (groundwork, proven by tests) |
| S4 | Story Mode on screen (menu, HUD, banners) | Sonnet 5.5 | high | S3 | Story Mode is playable; baddies stand still |
| S5 | Enemy brain | Fable 5.2 | high | S4 | Baddies walk up, punch, block; teacher throws slips |
| S6 | Play-test and tune, with Galvin | Opus 5.5 | medium | S5 | The level feels fair and fun |
| S7 | Online story mode | Opus 5.5 | high | S5 (S6 first is better) | Friends join a room and play the level together |
| S8 | Enemy sprites | Fable 5.2 | high | S2 + art from Galvin | Baddies are drawn characters, not boxes |

Run one at a time, in this order. S1 to S5 all edit `src/sim/step.ts` or the
enemy files, so never overlap them. The only safe overlap: S8's first half
(writing the image prompts) can happen any time after S2. S8's second half
edits the enemy JSON files, so not while S5 or S6 is running.

## Extra rules for the stage mode tasks

"Rules for every task" in Part 2 apply here too. In addition:

- LEVEL-1-1.md "Architecture rules" are not optional. If a task seems to need
  breaking one, stop and tell Galvin.
- Versus must behave exactly as before whenever `state.stage` is absent. The
  one exception is S1, which changes versus on purpose.
- Existing tests are not edited to make them pass. If one fails, the new code
  is wrong (or tell Galvin why the test is).
- Numbers in the spec are first-pass. If a number can't work, change it,
  say so, and update LEVEL-1-1.md in the same commit.
- Don't deploy to Cloudflare unless Galvin says so in that session.
- There are 286 tests today (262 before S3, 240 before S2, 230 before S1) (`npm test`). Two type checks: `npx tsc --noEmit`
  and `npx tsc -p tsconfig.worker.json` (the server build; it includes
  `src/sim`, so new sim files must pass it too).

---

## Task S1 — Crowd hits: one swing hits everyone it touches

Model: Opus 5.5 · medium. Depends on: nothing.
Files: `src/sim/step.ts` (`resolveHits` and every place `hasHitThisAttack` is
set), `src/sim/types.ts`, `src/sim/world.ts`, new `test/crowd-hits.test.ts`,
`BALANCING.md`, `SPECIALS.md` (one line: moves described as "hits both sides"
now really can).

Galvin decided 2026-12-08 (CLAUDE.md "Combat feel rules"): this applies to
versus too. Today `resolveHits` stops at the first fighter a hitbox touches.

1. Replace the single `hasHitThisAttack` flag with a per-swing list of victim
   ids. A swing hits every fighter its hitbox overlaps; each victim at most
   once per swing, including across a move's later hit frames.
2. Keep the two-pass order (collect on pre-hit state, then apply), so trades
   still work and fighter order never matters.
3. The attacker's +3 MP for a landed normal punch is earned once per swing,
   not once per victim. Each victim's block / guard is judged on its own.
4. With one possible victim the result must be identical to today.

Done when: new tests show (a) one punch into two fighters standing together
damages both, once each; (b) a multi-hit-frame special does not hit the same
victim twice; (c) one victim blocking and one not are each handled correctly;
(d) MP gain is +3, not +6; (e) two fighters swinging at each other still
trade. All 230 existing tests pass with no edits.
Verify: `npm test`, both type checks. In the running game: `npm run dev:cf`,
three browser tabs in one room, stand two bros together, punch them with the
third: both health bars drop. Tell Galvin this changes versus and what to try.

## Task S2 — Teams + the 3 enemy data files

Model: Opus 5.5 · medium. Depends on: S1.
Files: `src/sim/types.ts`, `src/sim/world.ts`, `src/sim/step.ts` (team check
only), `src/sim/characters/types.ts`, `src/sim/characters/index.ts`, new
`src/sim/characters/ri-student.json`, `ri-prefect.json`, `ri-teacher.json`,
`src/sim/index.ts`, `CHARACTERS.md`, new `test/teams.test.ts`.

1. `Fighter.team` and `Fighter.maxHealth`; `SpawnConfig` gets optional `team`
   (default -1 = no team) and optional health scale. `resolveHits` skips a
   pair only when both teams are equal and >= 0 (LEVEL-1-1.md "Engine
   additions" 2-3).
2. `CharacterDef` gains optional `ai` (parameter block) and optional
   character-level `placeholderColor`. Document both in CHARACTERS.md.
3. The three enemy files, numbers from LEVEL-1-1.md "Enemy roster" and "Enemy
   brain". Build from `brawler.json`'s frame map; drop states the enemy
   doesn't use. `spriteSheet: null`.
4. `ENEMIES` and `ALL_CHARACTERS` in the registry. `CHARACTERS` and
   `CHARACTER_LIST` stay the 11 playable bros.

Done when: tests show same-team fighters can't hit each other, different
teams can, team -1 behaves as today; enemies are not in `CHARACTER_LIST`;
each enemy's wind-up, damage and health match the table; the teacher's
Detention Slip fires through its real button sequence (pattern in
`test/specials.test.ts`), costs 40 MP, has at least 14 ticks wind-up and 30
recovery, and lands on a target 200 away but not on one 60 away.
Verify: `npm test`, both type checks. Nothing visible changes in the game;
say so plainly.

## Task S3 — Stage flow in the engine

Model: Opus 5.5 · high. Depends on: S2.
Files: new `src/sim/stage.ts`, new `src/sim/stages/level-1-1.json` and
`src/sim/stages/index.ts`, `src/sim/step.ts`, `src/sim/types.ts`,
`src/sim/world.ts`, `src/sim/index.ts`, new `test/stage.test.ts`.

Build LEVEL-1-1.md "Engine additions" 5-8, "Stage script" and "Flow":
`state.stage`, `createStageState`, the scrolling screen with player walls,
wave queue + spawn + alive cap + scaling, heal on wave clear, `koTicks` and
enemy removal, failed -> wave restart, won. Enemies have no brain yet: an
AI-controlled fighter with no brain gets empty input and stands still.

Done when `test/stage.test.ts` proves: same seed + inputs twice gives the
same fingerprint; intro then wave 1 spawns the listed enemies blinking in at
the right side; the alive cap holds and the queue drains in order; 1, 2 and 8
players get the documented enemy counts and teacher health; players are
stopped by the screen edges, enemies are not; the screen never scrolls left
and stops exactly at each `lockX`; clearing a wave heals living players and
opens the way; a dead enemy leaves the list 90 ticks after landing; a dead
player stays; everyone dead -> `failed` -> after 180 ticks the same wave
restarts with every player back at full health; clearing wave 4 -> `won`; a
scripted player (hold right, tap punch) gets from start to `won` against the
standing enemies. Every earlier test passes with no edits.
Verify: `npm test`, both type checks. Still nothing visible; say so.

## Task S4 — Story Mode on screen (one PC)

Model: Sonnet 5.5 · high. Depends on: S3.
Files: `src/render/renderer.ts`, `src/main.ts`, `index.html` (hint line),
`test/renderer.test.ts`. Do NOT edit `src/sim/`.

Build LEVEL-1-1.md "Screen", "Menus" and "Debug" (the F1 overlay and
`__broGame.stage()`; AI plan labels can show "-" until S5):
Story Mode button, the 1-or-2 player join screen, the story game loop (no
round reset; back to the main menu 300 ticks after `won`), camera from
`stage.scrollX`, players-only HUD with "KO", enemy health bars, placeholder
colours, banners, "GO" arrow. Phone: touch pad alone is Player 1.

Done when, in the running game (dev server, screenshots as proof): Story Mode
opens from the menu; solo works; Player 2 can join and leave on the select
screen; walking right scrolls; standing students can be beaten up; "GO"
shows between waves; LEVEL CLEAR returns to the menu; letting the timer run
with a player at 1 health shows LEVEL FAILED and the restart (use the debug
console or a test hook to set this up, don't wait for S5); `?touch=1` at
740x360 shows a solo touch player; versus looks and plays exactly as before.
Verify: preview config `dev` (serves under `/brofighters/`, read the log for
the real port), `npm test`, `npx tsc --noEmit`.
Tell Galvin: baddies stand still until S5.

## Task S5 — Enemy brain

Model: Fable 5.2 · high. Depends on: S4 (so the brain can be watched).
Files: new `src/sim/ai.ts`, `src/sim/step.ts` (the one call site),
`src/sim/types.ts` / `src/sim/world.ts` (`Fighter.ai` memory), the `ai`
blocks in the 3 enemy JSONs, new `test/ai.test.ts`, new `test/helpers/bot.ts`
(the headless bot player), `src/main.ts` only for the F1 plan labels.

Build LEVEL-1-1.md "Enemy brain", obeying every item under "Engine facts the
brain must respect". The brain is called from inside `step()`, is pure, and
its randomness comes from `state.rng`.

Done when tests prove: an enemy walks to an idle player, faces them and lands
punches; it turns around when the player is behind it; the prefect runs when
far and presses all 3 combo hits; the teacher fires Detention Slip through
real button presses only inside its range band and only with enough MP; no
more than `maxAttackersPerPlayer` enemies attack one player at once; enemies
don't end up standing on the same spot; nobody swings at a knocked-down or
blinking target; two full runs with the same seed are identical; an idle
player ends in `failed` and the wave restarts; the bot clears the level. Print
the bot report (waves cleared, seconds, health lost) for 1 and 2 bots in the
final message.
Verify: play Story Mode in the dev server with real key events, F1 on,
screenshot enemies mid-attack with their plan labels. `npm test`, both type
checks.

## Task S6 — Play-test and tune (Galvin plays, the session changes numbers)

Model: Opus 5.5 · medium. Depends on: S5. Galvin needs to be at the keyboard.
Files: `src/sim/stages/level-1-1.json`, the 3 enemy JSONs, `BALANCING.md`
(new "Story mode" section), `LEVEL-1-1.md` (final numbers).

Data changes only. Galvin plays solo, then two on one keyboard, and says what
feels wrong; the session changes numbers, re-runs the bot report before and
after each change, and reloads. First-pass targets to aim at before Galvin
plays: a solo clear takes 2-4 minutes; a careful solo player finishes with
30-60% health; a player who does nothing fails wave 1 within about 40 s; two
players are not swamped in wave 1. If something can only be fixed in the
engine, flag it; don't change `src/sim/*.ts` here.

Done when: Galvin says it is good enough to show friends, and the final
numbers are in LEVEL-1-1.md and BALANCING.md.

## Task S7 — Online story mode

Model: Opus 5.5 · high. Depends on: S5 (better after S6).
Files: `src/net/protocol.ts`, `src/net/netplay.ts`, `src/net/matchHost.ts`,
`src/server/room.ts`, `src/net/onlineScreens.ts`, `src/main.ts`
(`drawOnlineMatch`), `test/netplay.test.ts`, `test/protocol.test.ts`,
`scripts/online-fight-smoke.ts`, `ONLINE.md`. Read ONLINE.md first.

Build LEVEL-1-1.md "Online story mode": lobby mode picker, `mode` + `stageId`
in `MatchSetup`, story branch in `createMatch` / `advanceFrame`, `stage` in
`WireState`, `ALL_CHARACTERS` in `fromWire`, story start with 1+ players,
room ends the match 300 ticks after `won`, story camera and HUD in the online
draw path. No new per-frame messages.

Done when: `test/netplay.test.ts` has a story-mode run with 3 clients, one
400 ms late and one late joiner, all identical to the server with 0 heals; a
headless 8-player story match reports the client's prediction time per screen
refresh (aim under 4 ms on this PC; report the number either way);
`npm run smoke:fight -- --story` passes against the local server; two tabs
on `npm run dev:cf`: host picks Story, both play, LEVEL CLEAR returns both to
the lobby; online versus is unchanged (existing netplay tests and both smoke
scripts pass).
Verify: as above, plus both type checks. Then ask Galvin before deploying
(`npm run deploy:cf -- game`); after a deploy run both smoke scripts against
brofighters.galvingames.workers.dev and give Galvin steps to try it on his
phone with a friend.

## Task S8 — Enemy sprites

Model: Fable 5.2 · high. Depends on: S2, and art from Galvin.
Files: new `art/ri-student/`, `art/ri-prefect/`, `art/ri-teacher/`, new
`scripts/sprite_manifests/ri-*.json`, new sheets in `public/sprites/`,
`spriteSheet` + `spriteRect` values in the 3 enemy JSONs, `src/main.ts`
(load enemy sheets; bump `ASSET_VERSION`), `SPRITE_FIXES.md`.

First half (any time after S2): write the image prompts for the three
characters from LEVEL-1-1.md's art brief, in the style of the prompts already
in SPRITE_FIXES.md, listing exactly which poses each enemy needs (only the
states its JSON has). Give them to Galvin with numbered steps and where to
save the results. Second half (once the art is in the folder, and not while
S5 or S6 is running): cut and pack with `scripts/rebuild_sprites.py`, same
rules as the bros (one scale per character, feet on row 139).

Done when: `python scripts/measure_sprites.py ri-student ri-prefect
ri-teacher` reports 0 failing frames, and screenshots from a live Story Mode
game show all three drawn, at a steady size, feet on the floor.

## Status (stage mode)

- [x] S1 — Crowd hits (done 2026-12-08)
- [x] S2 — Teams + enemy data (done 2026-12-09)
- [x] S3 — Stage flow in the engine (done 2026-12-09)
- [x] S4 — Story Mode on screen (done 2026-12-09)
- [x] S5 — Enemy brain (done 2026-12-09)
- [ ] S6 — Play-test and tune
- [ ] S7 — Online story mode
- [ ] S8 — Enemy sprites (students + prefects, boys and girls, drawn by code on
  Galvin's request 2026-12-09: LEVEL-1-1.md "Enemy sprites as built". Teacher
  still a box. Real art from Galvin would replace them via this task.
  First half done 2026-12-09: image prompts + save paths in RI-ENEMY-ART.md.)

---

# Part 2 — Fix list from the 2026-12-07 review (all done)

Six tasks, each run in its own session. Background and measurements for every
item are in HANDOFF.md ("Update 2026-12-07"). Decisions already made by Galvin
are in CLAUDE.md ("Combat feel rules").

## Run order

| # | Task | Model | Effort | Depends on |
|---|------|-------|--------|------------|
| 1 | Engine bug fixes + remove auto-facing | Opus 5.5 | high | — |
| 2 | Drawing fixes (size, floating feet, hint) | Sonnet 5.5 | medium | 1 |
| 3a | Sprite rebuild pilot (Lawyer VD + Pope) | Fable 5.2 | high | — |
| 3b | Sprite rebuild, remaining 8 characters | Fable 5.2 | high | 3a approved by Galvin |
| 4 | MP bar for specials | Opus 5.5 | high | 1, 2 |
| 5 | Slower pace + commitment + guard break | Opus 5.5 | high | 4 |

Run one at a time, in this order. The only safe overlap: Task 3a/3b touch art
files and sprite coordinates only, so they may run alongside Task 1 or 2.
Never run 3b, 4 and 5 at the same time — all three edit the character files.

## Rules for every task

- Read CLAUDE.md and HANDOFF.md first. Do only this task; flag anything else
  in one line, do not fix it.
- The simulation must stay deterministic and DOM-free (CLAUDE.md constraints).
  Any new per-fighter value lives on `Fighter` in `src/sim/types.ts` and is
  initialised in `createFighter` (`src/sim/world.ts`).
- Finish with `npm test` and `npx tsc --noEmit` both green. Add a test for
  every behaviour you change.
- Verify in the running game yourself (Rule 2). The dev server serves at
  `/brofighters/` and may start on a different port than configured — read the
  server log for the real port. Screenshots of the preview DO work.
- `git add` only the files you changed (another session may be working in
  this folder). Commit and push to main when verified. Update HANDOFF.md, and
  tick the task off at the bottom of this file.
- Final message to Galvin: plain language, result first, what he should look
  at in the game to confirm.

---

## Task 1 — Engine bug fixes + remove auto-facing

Files: `src/sim/step.ts`, `src/sim/types.ts`, `src/sim/world.ts`, `test/`.
Do NOT edit character JSON files or the renderer.

1. **Momentum never stops (A1).** `vx` is only reset in free-control states.
   - On starting any ground attack or special, zero the carried-in `vx` and
     `vdepth` before the first frame's impulse is applied. Impulses authored
     in the move data must keep working exactly as now (special lunges rely on
     them) — do not add friction to attack states.
   - In `applyHit`, knockback replaces the victim's x-speed instead of adding
     to it (a victim walking into a punch must move away from the attacker).
   - While grounded in `hit` or `knockdown`, and for dead fighters and during
     round-over, apply ground friction so the body stops within a short slide
     (target: under ~60px of floor slide after landing from a knockdown).
2. **Attack in mid-air (A2).** Ignore the attack button while airborne in the
   `jump` state. Do not add a new air attack.
3. **Accidental specials (A3).** A special only fires if block is HELD on the
   tick its final button is pressed. Tapping and releasing block must never
   arm a special.
4. **Player 1 wins trades (A4).** In `resolveHits`, collect every connecting
   hit first using the pre-hit state, then apply them all, so two simultaneous
   attacks both land regardless of fighter order.
5. **Knockdown (A5).** The get-up countdown starts when the body lands, not at
   the hit. On getting up the fighter gets a short invulnerability window
   (new `invulnTicks` field, constant in `constants.ts`, start at 30 ticks)
   during which `resolveHits` skips them as a victim.
6. **Remove auto-facing (decided).** Delete `faceNearestOpponent`. Facing
   changes only from the player's left/right input in free control; it does
   not change while blocking. "forward"/"back" command tokens are relative to
   the current facing. Spawns already face inward.

Tests to add: walk→punch does not slide; knocked-down and KO'd bodies stop;
victim walking into a punch moves away; air punch ignored; tapped-block does
not fire a special, held-block does; simultaneous punches damage both;
get-up invulnerability; a fighter with an opponent behind them does not turn.
Existing `test/specials.test.ts` (all 31 specials land) must still pass.

Done when: all of the above are tested and green, and in the running game a
punch from a walk stops the fighter, and a KO'd body stays near where it fell.

## Task 2 — Drawing fixes

Files: `src/render/renderer.ts`, `index.html`. Do NOT edit the sim.

1. **Remove depth scaling (A7).** Fighters are drawn at scale 1 everywhere on
   the field. Round all sprite draw positions to whole pixels.
2. **Floating feet (A6).** Sprite cells are 96x148 with the feet line at
   y=139, but the renderer puts the cell bottom on the floor, so every fighter
   hovers ~9px above their shadow. Anchor the feet line (not the cell bottom)
   to the floor. Use a named constant; keep the debug hitbox overlay (F1)
   aligned with the sprite.
3. **Get-up blink.** While `fighter.invulnTicks > 0` (added in Task 1), blink
   the sprite so players can see the protection.
4. **Stale hint (A8).** The line under the game still says "Special:
   block+back+jump". Replace with the current rule: hold Defend + a direction
   + Attack or Jump (see Move List).

Done when: screenshots show feet touching the shadow at the back, middle and
front of the field, and the fighter is the same pixel height in all three.

## Task 3a — Sprite rebuild pilot: Lawyer VD and Pope Benedict Max

Files: a new packing script under `scripts/`, the two sheets in
`public/sprites/`, `spriteRect` values in `src/sim/characters/lawyer-vd.json`
and `pope-benedict-max.json`, `ASSET_VERSION` in `src/main.ts`,
`SPRITE_FIXES.md`. Do NOT change frame ids, durations, hitboxes or any sim code.
Python 3 with Pillow and numpy is installed on this machine.

Why: the current sheets were packed by squashing every frame into Template
Guy's outline for that frame, so characters shrink to 50–75% mid-move. The
original art (`art/lawyer-vd/lawyer-vd-sprite-sheet-draft.png`,
`art/pope-benedict-max/pope-benedict-max-sprites-source.png`) has the
character at a consistent size. Rebuild from it.

1. Cut the individual poses out of the source sheet. The source is RGB on a
   black background and these characters wear dark clothes — remove the
   background by flood-filling from the image border, not by keying all dark
   pixels, and check visually that suits/hair are not eaten.
2. **One scale per character, never per frame.** Choose the scale that makes
   the standing idle body 112px tall (head top at y=28, feet at y=139 in the
   96x148 cell; the Pope's hat may extend above y=28). Apply that same scale
   to every pose of that character.
3. Anchor each pose by the feet/ground contact at y=139 and centre it on the
   body (torso/feet), not on the bounding box — effects must not drag the
   character sideways. Airborne poses keep their intended height.
4. If a pose plus its effect is wider than 96px at the fixed scale, give that
   frame a wider cell centred on the feet (the renderer centres any cell
   width on the fighter). Never shrink a pose to fit.
5. Map poses to the game's states by looking at them: idle 3, walk 6, run 8,
   jump 4, block 1, hit 2, knockdown 5, punch1 3, punch2 3, punch3 6,
   doubleJumpDash 3, doubleJumpAttack 6, special1 3 (`sp_*`), special2 6
   (`b1_*`). Leave special3 as it is (placeholder). Every frame must show the
   whole character — no effect-only frames, no scenes. Where the source has no
   suitable pose, reuse the nearest correct pose of the same character and
   list the gap in SPRITE_FIXES.md under "needs new art".
   Known wrong picks to fix: Lawyer's run row is a gavel lunge, his special
   and dash-attack active frames are a purple effect with no lawyer; Pope's
   walk/run alternate two sizes, his hit frame is a glowing book, his special
   wind-up is him lying on the floor.
6. Keep the old sheets as backups under `art/<char>/`. Bump `ASSET_VERSION`.
7. Prove it: write a measurement script that prints each frame's height vs
   idle and its feet line, and save a before/after contact sheet per character
   to `art/review/<char>-before-after.png`. Upright poses should be within
   about 12% of idle height and every grounded pose's feet at y=139.

Done when: both characters hold their size through walk, run, punch combo,
hit, knockdown and specials in the running game, and the two before/after
images exist for Galvin to eyeball. Stop there and ask Galvin to approve
before anyone starts Task 3b.

## Task 3b — Sprite rebuild: remaining characters

Galvin approved the Task 3a pictures on 2026-12-07 — this task is clear to
start. Read "How the
rebuild works" and "Lessons from the pilot" at the top of SPRITE_FIXES.md first.

Same rules, same script as Task 3a, for: Baller Bin, Dotard Yao, Radio Yap,
Gastro Sian, Lossy, Lewd, Dentist Ivan, All-In Bay. Source art is under
`art/<char>/` (files named `*sprite-sheet-draft*` or `*sprites-source*`).
All-In Bay is mostly fine — check him, and fix only what the measurement
flags (his knockdown flying frames are squashed flat). Dentist Ivan's feet
currently sit 4–10px high; the rebuild must put them at y=139. Template Guy
(`brawler`) is the reference and is not touched.

Done when: the measurement script passes for all 10 friend characters,
before/after images exist for each, and SPRITE_FIXES.md is rewritten to list
only what genuinely still needs new art from ChatGPT.

## Task 4 — MP bar for specials

Files: `src/sim/` (types, world, constants, step, `characters/types.ts`), all
character JSON files (scripted edit — they share one structure),
`src/render/renderer.ts`, `src/main.ts` (Move List), tests, `SPECIALS.md`,
`BALANCING.md`, `CHARACTERS.md`.

1. Every fighter has `mp`. Constants: max 100, round starts at 100, refill
   1 MP every 12 ticks (about 5 per second). Landing an unblocked normal
   punch gives +3 MP.
2. Each special in the character data gets an `mpCost`. First pass: move 1 =
   20, move 2 = 30, move 3 = 40; the two zero-damage utility moves (Yao's
   Flash, All-In Bay's River Bluff) = 15. Template Guy's Rising Fist = 20.
3. A special fires only if the fighter has enough MP; the cost is deducted
   when it starts. Without enough MP the input falls through to the normal
   attack/jump.
4. HUD: a thinner blue MP bar under each health bar. Move List screen shows
   each move's MP cost.
5. Document costs in SPECIALS.md, the knobs in BALANCING.md, the new field in
   CHARACTERS.md.

Tests: cost deducted; blocked at insufficient MP; refill rate; MP gain on
punch hit; determinism test still passes; all specials still land with MP.

Done when: in the running game three specials in a row drain the bar and a
fourth does not come out until it refills.

## Task 5 — Slower pace, commitment, guard break

Files: `src/sim/constants.ts`, `src/sim/step.ts`, all character JSON files
(scripted), tests, `BALANCING.md`. These are first-pass numbers — get them
in, make the tests pass, and record the final values in BALANCING.md.

1. **Movement.** Walk 4.2 → 3.0, depth walk 2.6 → 2.0, run 6.2 → 5.0,
   forward-jump speed 5.5 → 4.0. Jump floatier at the same height: gravity
   0.9 → 0.6, jump velocity 14 → 11.5 (air time about 0.5 s → 0.65 s). The
   dash-jump has its own gravity and a distance derived from the normal jump —
   check its travel distance stays about the same on screen. Lengthen walk and
   run animation frames to match the slower speed so feet don't skate.
2. **Punches.** punch1/punch2 startup 3 → 5 ticks, recovery +2 ticks. punch3
   startup 6 → 9, recovery 17 → 22. The combo must still connect on a
   standing opponent.
3. **Specials.** Every special has at least 14 ticks (about 230 ms) of
   wind-up before its hit frame and at least 30 ticks (500 ms) of recovery
   after it. Add the wind-up as a NEW frame before any frame that carries a
   movement impulse — do not stretch the impulse frame, or the move's arc
   changes and it will miss.
4. **Dash-jump landing** recovery 6 → 18 ticks.
5. **Guard break.** Each fighter has a guard value (max 40). A blocked hit
   drains guard by the hit's full damage. Guard refills 1 per 3 ticks while
   not blocking. A hit that takes guard to 0 breaks it: the defender takes
   that hit unblocked, is stunned for 45 ticks, and guard resets to full.
   (A full punch combo is 25, so it does not break guard alone; combo plus a
   special does.)

Tests: update any hard-coded timings; all specials still land; guard breaks
at the threshold and not before. Print a before/after table of startup and
recovery (in ms) and time-to-cross-the-screen in the final report.

Done when: tests are green and, in the running game, a missed special leaves
the fighter visibly stuck long enough to be punished.

---

## Status

- [x] Task 1 — Engine bug fixes + remove auto-facing (done 2026-12-07)
- [x] Task 2 — Drawing fixes (done 2026-12-07)
- [x] Task 3a — Sprite rebuild pilot (done 2026-12-07; **approved by Galvin 2026-12-07** —
  Task 3b may start)
- [x] Task 3b — Sprite rebuild, remaining characters (done 2026-12-07; pictures in
  `art/review/`, awaiting Galvin's look)
- [x] Task 4 — MP bar (done 2026-12-07, numbers exactly as briefed. Done-check only
  holds for frame-perfect chaining: at human speed the bar refills ~20 MP during
  the three moves, so a 20 MP 4th special still comes out; Yao and All-In Bay
  can always afford a 4th via their 15 MP move. Galvin 2026-12-07: **keep it as
  is** — MP keeps refilling while a special plays; accepted as done.)
- [x] Task 5 — Pace, commitment, guard break (done 2026-12-07; final values in BALANCING.md)
