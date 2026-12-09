# HANDOFF.md — session state

_Last updated: 2026-12-09_

## Update 2026-12-09 (latest): GALVIN'S RI ENEMY ART IS IN (TASK S8 DONE)

- Galvin generated 5 sheets from RI-ENEMY-ART.md (boy/girl student, boy/girl
  prefect, teacher). Sources in `art/ri-*/`. New `scripts/pack_ri_sprites.py`
  (reuses rebuild_sprites.py's cutout/scaling) packs every look of a character
  into ONE shared cell layout, because `spriteVariants` share spriteRects.
- Replaced the code-drawn sprites below; `scripts/draw_ri_sprites.py` deleted
  (re-running it would have overwritten the art). Teacher has a sheet now.
- Idle heights: student 106, prefect 110, teacher 116 (bros 112).
- Prefect jab: the art drew the fist already out in the wind-up slot, so
  p1_0 uses the guard pose (r3c2). Teacher idle skips r0c0 (no file in it).
- Checks: measure_sprites 0 failing frames on all 5 sheets (girls via
  `--sheet`), 330 tests, both tsc. Live (dev server): wave 1 girl+boy students,
  wave 4 teacher + students drawn, no console errors. ASSET_VERSION bumped.
- **Deployed 50e2d33** on Galvin's "Deploy it" (`npm run deploy:cf -- game`
  from a clean worktree, 330 tests + both tsc green there): live JS and all 5
  RI sheets identical to the build, `online-smoke.mjs` + `smoke:fight` PASS
  live. Live version fe22f44f.

## Update 2026-12-09: RI UNIFORM SPRITES FOR STUDENTS + PREFECTS (superseded)

Galvin sent a photo of RI students and asked for male + female uniform enemies.
- Uniform written into LEVEL-1-1.md "The RI uniform": white short-sleeve shirt
  with crest; boys white trousers + black belt + white sneakers; girls green
  pleated skirt, white socks, black shoes. Prefect adds tie + gold badge.
- `scripts/draw_ri_sprites.py` draws all frames by code (no image model) into
  the cells the enemy JSONs already had, so no spriteRect changed. 4 sheets in
  `public/sprites/ri-{student,prefect}[-girl]-row-sheet.png`, preview in
  `art/review/ri-uniforms-preview.png`. measure_sprites: 0 failing frames on
  all 4 sheets (girl sheets via `--sheet`).
- New renderer-only field `spriteVariants` on CharacterDef; the renderer picks
  sheet `id % (1 + n)` (`sheetKeyFor` in renderer.ts), so boys and girls
  alternate. `main.ts` now loads ENEMIES sheets; ASSET_VERSION bumped.
- The S6 tuning numbers in the enemy JSONs were NOT committed: the commit was
  built in a clean worktree with only the 2 sprite lines per JSON added.
- Teacher is still a coloured box. Not deployed.
- Live check (dev server): wave 1 boy + girl students, wave 3 girl/boy students
  + girl prefect, all drawn, punching, feet on the floor, no console errors.

## Update 2026-12-09: TASK S6 DONE + DEPLOYED — NEXT = S7 (online story) or S8 (teacher art)

- Galvin played: "overall it kind of works"; level is short next to LF2,
  accepted for v1; his other wants are engine features, not level problems.
- Committed 6512099 (tuning + 10 roster-pinning tests updated + LEVEL-1-1.md
  "Tuning (task S6)" + BALANCING.md "Story mode"). Built from a clean
  worktree: 330 tests, both tsc green.
- **Deployed 6512099** (`npm run deploy:cf -- game` from a clean worktree, on
  Galvin's "yes, deploy fix"): live JS identical to the build, teacher 400
  in the live bundle, `online-smoke.mjs` + `smoke:fight` PASS live.
  **Then deployed 5984a2a** (adds bbd1b01's RI sprites; Galvin's "yes,
  deploy sprites"), clean worktree, 330 tests: live JS + all 4 RI sheets
  identical to the build, both smoke tests PASS live. Teacher still a box.
- Notes below were written mid-task; the numbers in them are the final ones.

- First-pass numbers (committed in 6512099): student HP 60->80,
  damage 5/6->6/7, ai attackChance 60->75, thinkTicks 24->22, retreatTicks
  30->24; prefect HP 120->160; teacher HP 320->400. Stage JSON unchanged.
- Bot report after (seeds 1-6): solo ~104 s, ends ~55% health; 2 bots ~62 s,
  wave 1 costs ~5% each; idle player fails in ~42-49 s. Before: 86 s / 74% /
  48 s / 59-66 s idle.
- 10 tests pin the old spec numbers (teams, stage scaling, "enemy numbers
  match LEVEL-1-1.md"): update them with LEVEL-1-1.md in the final commit.
- **Two enemy-brain bugs FIXED and committed (Galvin said "fix bugs"),
  `src/sim/ai.ts` + 2 new tests in test/ai.test.ts:**
  1. Side flip-flop: an enemy within 16 px (x) of its target re-picked its
     side every tick, so a wobbling player at the screen wall left the
     teacher walking left/right forever (level never ended; 1 bot run in 80
     at student attackChance 80). Now the leader within `AI_SIDE_DEADZONE`
     fights from the side it faces. 0 stuck runs in 80 at attackChance 75,
     80 and 90.
  2. Merged blocks: a block rolled on the tick the last one ended was held
     straight on (one block > 40 ticks), which made student thinkTicks <= 21
     fail a test. Now the brain lets go of block for one tick in between;
     thinkTicks is free again.
  With the committed (untuned) numbers all 330 tests pass, both tsc green.
- Bot report scripts: scratchpad report.ts / seeds.ts (esbuild-bundled, import
  test/helpers/bot.ts) — rewrite if the scratchpad is gone.

## Update 2026-12-09: TASK S5 DONE — NEXT = TASK S6 (Galvin plays)

The baddies fight back. Story Mode is a real level on one PC now.
- **Deployed 2026-12-09** on Galvin's "commit, push to repo, deploy" (commit
  d1f8bec = S2-S5, `npm run deploy:cf -- game`, clean working folder, 328
  tests + both tsc green) to brofighters.galvingames.workers.dev: live JS
  matches the build byte for byte, `online-smoke.mjs` + `smoke:fight` PASS
  live. Story Mode is on the live site's menu, one PC only (online = S7),
  numbers untuned (S6).
- **Correction (same day, later):** three sessions deployed within minutes
  while a fourth was editing the enemy JSONs (uncommitted tuning: student 80
  HP, prefect 160, teacher 400). One of those builds caught the half-edited
  files, so the live game briefly had teacher 400. **Redeployed from a clean
  `git worktree` of f546d56** (same code as d1f8bec): live JS matches that
  build byte for byte, enemies live = 60 / 120 / 320, both smoke tests PASS
  live. Rule: deploy from a clean checkout, never while another session has
  uncommitted edits in this folder.
- Code: new `src/sim/ai.ts` (`think(state, fighter) -> { input, memory, rngSeed }`,
  pure), one call site in `step()` (fighter has no input-map entry + its character
  has an `ai` block), `Fighter.ai` memory (`AiMemory` / `AiPlan` in `types.ts`, set
  in `createFighter` only for AI characters, so bros have no `ai` field). No enemy
  JSON number changed. `src/main.ts` / renderer untouched: S4's F1 label already
  read `Fighter.ai`.
- Behaviour and every choice the spec left open: **LEVEL-1-1.md "As built (task
  S5)"**. Short version: walk to a spot beside the nearest player, turn with a tap,
  roll attack / block / wait each decision; at most 2 attack one player (from
  opposite sides, the second walks round), the rest hover 120-160 away; nobody
  swings at a downed or blinking player; prefect runs and presses all 3 hits;
  teacher throws Detention Slip from 150-260 away when it has 40 MP.
- Tests: new `test/ai.test.ts` (33) + `test/helpers/bot.ts`. **328 pass**, both
  tsc configs green. The brain was broken on purpose 21 different ways; a test
  failed for 18. The 3 not caught are doubled-up safety checks, where a second
  check still enforces the rule (attacker flag vs standing spot, MP checked at
  the decision and again at the press, a spare "don't hold Attack" guard).
- **Two older tests were edited, on purpose:** `test/stage.test.ts`'s `tick` helper
  now gives every enemy an explicit empty pad (which wins over the brain), so the
  S3 stage-flow tests still run against enemies that stand still; two titles that
  said "no brain yet" were reworded. `test/renderer.test.ts`: the F1 label test
  expected "-" for an enemy and now expects "enter > 0".
- Bot report (untuned numbers, seeds 1/2/3): 1 bot clears 4/4 in 84 / 91.5 / 83.4 s
  losing 234 / 289 / 284 health; 2 bots clear in 50.3 / 45 / 51.7 s losing
  160+149 / 50+50 / 80+58. Idle player: LEVEL FAILED after ~63 s, wave restarts.
  S6's targets (2-4 min solo clear, idle fails within ~40 s) are not met: S6 tunes.
- Live check (dev server, real key events, F1 on): students walk in, one punches
  from the right ("attack > 0") while the other walks round behind ("approach >
  0") and then punches from the left; my F presses took them 60 -> 33 and 60 -> 21;
  wave 4 (reached with `__broDev.killEnemies`): teacher "special > 0", MP 100 -> 61,
  slip hit from 229 away, third enemy "hover > 0". No console errors.
- Found only in the live game, fixed: the second attacker used to stop on top of
  the first and punch from there. Now covered by a test.
- Flagged, not fixed: **S7 must add `ai` to `WireState` / `toWire` / `fromWire`**
  (`src/net/netplay.ts`). The careful (blocking) test bot does worse solo than the
  plain one (104 s, 351 lost): facing one student means the other hits its back.
  With 4-8 bots the level is over in ~37 s (S6). `aiPlanLabel` in the renderer
  still reads `Fighter.ai` through a cast and its comment says "until task S5".
- Test harness tip: to screenshot a moment, replace `requestAnimationFrame` in the
  page with one that stops calling back when `__broGame.fighters()` matches (e.g.
  an enemy in `punch1`), take the screenshot, then call the held callback.
- Not deployed.

- **Deployed 2026-12-09** on Galvin's "deploy" (commit d1f8bec, clean tree, 328
  tests green, `npm run deploy:cf -- game`) to brofighters.galvingames.workers.dev:
  live JS matches the build byte for byte, `online-smoke.mjs` + `smoke:fight`
  PASS live. Story Mode is on the live site for couch play only (online story = S7);
  not checked live by hand.

## Update 2026-12-09: TASK S4 DONE (then S5)

Story Mode is now playable on one PC (and a phone, solo). **Baddies stand still
until S5.** No `src/sim/` file changed.
- Menu: main menu has a **Story Mode** button (hotkey S). Select screen: Player 1
  picks a bro; Player 2's Attack key (Numpad 1) or the Join / Leave button adds or
  removes Player 2; Enter / F / Start goes straight in (stage names its arena).
  Phone: only the touch pad, no P2 panel.
- Game loop (`src/main.ts`): no round reset; back to the main menu 300 ticks after
  `won`; camera = `stage.scrollX`, glided between ticks. `cameraFor` moved into
  `src/render/renderer.ts` (story = scrollX, versus = old centre-of-all).
- Renderer: players-only HUD with "KO", enemy health bars (teacher also its name),
  enemies in `placeholderColor`, banners (stage name, "Wave n / N", blinking GO
  arrow, LEVEL FAILED + countdown, LEVEL CLEAR + countdown), F1 stage panel +
  per-enemy plan label ("-" until S5; `aiPlanLabel` reads a future `Fighter.ai.plan`).
- Debug: `__broGame.stage()`, `__broGame.fighters()` now has team / depth / plan.
  **Dev-server only** `__broDev` (`setHealth`, `killEnemies`, `killPlayers`,
  `killFighter`) — checked absent from the production build.
- Tests: 295 pass (new: 11 in `test/renderer.test.ts` — HUD players-only, KO,
  enemy bars, placeholder colour, banners per phase, versus has none, F1 overlay,
  `cameraFor`), both tsc configs green.
- Live check (dev server, real key presses): menu -> solo story; P2 join + leave;
  a scripted player punched a student 60 -> 9 HP; GO arrow, screen scrolled 0 -> 240
  -> 480 -> 720 through all 4 waves; teacher bar + name; LEVEL CLEAR -> menu after
  ~5 s; 2 players with P2 "KO" then LEVEL FAILED -> wave restarted with both at 500;
  `?touch=1` at 740x360 = solo touch player (id 200) with buttons; versus untouched
  (team -1, both HUD bars, KO -> round reset). No console errors.
- As predicted in S3: a punch3 knockdown threw a 9 HP student past the right wall,
  out of reach, so a standing-only fight can't always finish a wave until S5.
- Flagged, not fixed: `index.html` still says "Gamepads auto-join" (false for couch
  play); Template Guy has no portrait so the select panel is empty for him
  (pre-existing); `STAGE_WON_RETURN_TICKS` lives in the renderer because `src/sim/`
  was off limits — S7 may want it in the sim.
- Not deployed.

## Update 2026-12-09 TASK S3 DONE (then S4)

The stage flow now runs inside `step()`. Still nothing visible in the game.
- Code: new `src/sim/stage.ts` (`createStageState`, screen walls, wave queue +
  spawn + alive cap + scaling, heal on clear, scrolling, KO removal, failed ->
  wave restart, won), `src/sim/stages/level-1-1.json` + `stages/index.ts`
  (`STAGES`, `getStage`, `StageDef`). `GameState.stage?` (`StageState`) and
  `Fighter.koTicks` in `types.ts`. `step()` calls `applyScreenWalls` after
  movement and `updateStage` instead of `updateRoundFlow` when `state.stage`
  exists; versus path unchanged. Brainless enemies get empty input (comment
  marks where S5's brain goes).
- **Spec number changed (LEVEL-1-1.md "Engine additions" 7):** enemies spawn
  60 INSIDE the screen edge, not 60 outside. Outside, a standing enemy is out
  of reach of every punch (wall 920 + reach 94 < 1020), so S4 could never beat
  a standing student. Other choices recorded there: extras spawn after the
  listed enemies, alternating sides, depths 50/150/100/75/125; a same-tick
  last-player/last-enemy KO counts as failed.
- Tests: new `test/stage.test.ts` (24), covers every TASKS.md S3 check plus a
  headless bot that beats all 11 enemies with real punches and reaches `won`
  (~5,400 ticks). "Hold right, tap punch" alone can't do it (enemies stand at
  other depths and some appear behind), so the bot also steps up/down and
  turns. 286 pass, both tsc configs green, no earlier test edited.
- Flagged, not fixed (S7's files): `WireState` / `toWire` / `fromWire` in
  `src/net/netplay.ts` drop `state.stage`, so `stateFingerprint` ignores stage
  progress (the S3 determinism test fingerprints the whole state instead).
- Known for S4: with no brain, a punch3 knockdown can throw a standing
  student past the right wall, out of reach, until S5. S4 should use a debug
  hook to finish waves when checking LEVEL CLEAR.
- Not deployed.

## Update 2026-12-09: TASK S2 DONE — NEXT = TASK S3

Teams, per-fighter max health and the three enemy data files. Nothing
visible changes in the game.
- Code: `Fighter.team` (-1 = no team) and `Fighter.maxHealth`; `SpawnConfig`
  gains optional `team` and `healthScale`. `resolveHits` skips a pair only
  when both teams are equal and >= 0. `CharacterDef` gains optional
  `placeholderColor` and `ai` (`AiParams`). Registry: `ENEMIES` and
  `ALL_CHARACTERS`; `CHARACTERS` / `CHARACTER_LIST` still the 11 bros.
- Data: `src/sim/characters/ri-student.json`, `ri-prefect.json`,
  `ri-teacher.json`, generated from `brawler.json`'s frames, numbers from
  LEVEL-1-1.md (no number changed). Choices the spec left open: "punch
  wind-up" applies to every punch of the chain; student punch1 recovery is
  14 too; students and teacher have `runSpeedX` = walk speed (a double-tap
  would otherwise run at the 5.0 default); teacher heavy punch = one state
  `punch1` (hitstun 24, knockback 7/6); Detention Slip hitbox reaches
  140-260 in front, 6 ticks active, 20 wind-up, 30 recovery.
- Tests: new `test/teams.test.ts` (22). 262 pass, both tsc configs green.
  Removing the team check makes 3 of them fail (checked).
- Live check: `npm run dev`, character select still wraps after 11 bros,
  a versus punch took 500 -> 494, no console errors.
- Flagged, not fixed (belongs to S7): `fromWire` in `src/net/netplay.ts`
  still uses `CHARACTERS`, so a state holding enemies would break there.
- Not deployed.

## Update 2026-12-08 (S1): TASK S1 DONE — NEXT = TASK S2

One swing now hits everyone it touches (versus too).
- Code: `Fighter.hasHitThisAttack` replaced by `hitVictimIds` (per-swing
  victim list) + `swingEarnedMp`; `resetSwing()` in `src/sim/step.ts` clears
  both wherever a new swing starts. `resolveHits` no longer breaks after the
  first victim. Two-pass order kept (trades still work).
- Tests: new `test/crowd-hits.test.ts` (10). 240 pass, both tsc configs green.
  6 of the new tests fail on the old code (checked via git stash).
- 1v1 unchanged: 121 random 1500-tick fights (every character pairing) gave
  byte-identical fighter state before and after.
- Live check: `npm run dev:cf`, 3 tabs in one room, two bros stood together,
  one punch took both from 500 to 494 HP.
- Docs: BALANCING.md (crowd-hit note, MP once per swing), SPECIALS.md,
  CLAUDE.md (removed the "until S1" sentence).
- **Deployed 2026-12-08** on Galvin's "commit and push and deploy" (commit
  4af3017, `npm run deploy:cf -- game`, clean working folder) to
  brofighters.galvingames.workers.dev: live JS matches the build byte for
  byte, `online-smoke.mjs` + `smoke:fight` PASS live. The 3-player crowd hit
  was checked locally only (`dev:cf`), not on the live site.
- Testing tip: a tab that joined via console `createAndJoin` stays on the main
  menu and ignores keys until you click "Play Online".

## Update 2026-12-08 (later): STAGE MODE PLANNED — NEXT = TASK S1

Fable checked LEVEL-1-1.md and the Opus assessment below against the live
code. **No game code changed.** 230 tests, both tsc configs green before and
after (docs only).
- **LEVEL-1-1.md rewritten in place** to match today's game. Its last section
  lists everything that was wrong, stale or missing in the July version.
- **TASKS.md Part 1 = the build, tasks S1-S8**, each with files, done-check,
  how to verify, model + effort. Prompt per task: "Do Task S1 in TASKS.md.
  Read CLAUDE.md, HANDOFF.md (top entry) and LEVEL-1-1.md first."
- **Galvin's decisions 2026-12-08** (in LEVEL-1-1.md "Product decisions",
  CLAUDE.md, ONLINE.md): online co-op in v1; whole room up to 8 (one PC: 1-2
  on the keyboard); a knocked-out friend stays out until the level ends; one
  swing hits everyone it touches, **in versus too** (new CLAUDE.md combat
  feel rule, built by S1).
- Main technical calls (Claude's): the enemy brain runs INSIDE `step()` (so
  couch, server and client prediction all get it with no extra messages);
  the screen scroll position lives in the sim with walls for players; enemy
  characters go in a separate registry so they never show in pickers; one
  brain driven by an `ai` block in each enemy's JSON.
- **Where the Opus assessment below was wrong:**
  - The camera is not in the renderer. `cameraFor()` in `src/main.ts` centres
    on ALL fighters, and nothing stops a player walking past a "gate".
  - "Online co-op needs the AI to run in the room server too" misses the real
    work: `WireState` in `src/net/netplay.ts` lists fields by hand (stage
    progress would be dropped), `createMatch` / `advanceFrame` are hard-wired
    to versus spawns and round resets, the lobby has no mode, 2 players are
    needed to start.
  - Its to-build list missed: one swing only hits one fighter; the HUD draws
    a bar for every fighter; enemies registered as characters would show in
    character select / Move List / online lobby; character select always
    makes two fighters (no solo); the renderer ignores `placeholderColor`;
    no projectiles exist for the teacher's "throw"; the AI needs memory.
  - "AI must tap block, forward, attack within 0.5s": it can press all three
    on one tick. The real traps are no auto-facing and needing a released
    button the tick before.
  - Gamepads: the spec was right to leave them out. Couch gamepads still
    don't join (`ensureDefaultRoster`); they only work online.
  - Size: medium for one PC, but 8 sessions with online + 8 players.
- Flagged, not fixed: `AGENTS.md` still says no online and no stage mode;
  `index.html` hint says "Gamepads auto-join" (false for couch play).
- Galvin confirmed 2026-12-08: when everyone is knocked out and the wave
  restarts, everybody comes back, including friends knocked out in an
  earlier wave (LEVEL-1-1.md "Product decisions").

## Update 2026-12-08: STAGE MODE (PvE) — ASSESSED, NEXT = FABLE PLANS IT

Galvin asked how hard a walk-right-and-fight stage mode would be. Opus's
assessment (no code changed): **medium**. The approved design already exists
in **LEVEL-1-1.md** (2026-07-10), and the engine already fits it: N fighters,
input-driven, characters as data, the arena is 1680 wide with a scrolling camera
(`cameraX` in `src/render/renderer.ts`), which matches the spec's stage length.
To build: teams (no friendly fire), wave spawning inside `step()`, deterministic
enemy AI (`src/sim/ai.ts`) that only emits InputStates, stage phase flow
(fail/win), Story Mode menu button, 3 enemy character JSONs. Long poles:
making the AI fun (needs Galvin's play-testing) and 3 enemy sprite sheets
(placeholder boxes are OK for v1).
- **LEVEL-1-1.md is stale** (written before): MP bar (teacher's special must
  cost MP), guard meter, tap-in-strict-order specials (AI must tap
  block, forward, attack within 0.5s), online play + phone mode (spec says
  local only; online co-op would need the AI to run in the room server too),
  gamepads, "47 tests" (now 230+). Co-op "up to 2" may be worth widening.
- Galvin chose **Fable, high effort** for the next session. Its job is
  check + plan only, no game code. Prompt to paste:

> Read CLAUDE.md, HANDOFF.md (top entry), LEVEL-1-1.md, SPECIALS.md,
> ONLINE.md and MOBILE.md. Then check the existing stage-mode work against
> the live code (`src/sim/step.ts`, `types.ts`, `world.ts`, `src/render/`,
> `src/main.ts`, `src/server/`, `test/`): list every place LEVEL-1-1.md is
> wrong, stale or missing something, and every place Opus's assessment in
> HANDOFF.md is wrong. Then plan the entire stage-mode build: update
> LEVEL-1-1.md in place so it matches today's game, and split the build into
> ordered tasks (each with files touched, what "done" looks like and how to
> verify it, and a suggested model + effort). Write the task list into
> TASKS.md. Ask Galvin only the product questions (e.g. online co-op in v1
> or not, how many players), in plain language, one recommendation each.
> Do not write game code. Commit only the files you changed and push.

## Update 2026-12-08: SPECIAL 3 SPRITES + ATTACK-SPECIAL FIX

Galvin spotted a red box with an eye during a fight: that was the renderer's
placeholder, shown for every fighter's 3rd special (no art existed). All 10
now use poses from their own original art (table in **SPRITE_FIXES.md
"Special 3"**). Only `scripts/sprite_manifests/*.json` (new c1_* frames +
a few new pose boxes), the packed sheets and the c1_* `spriteRect`s changed.
- Verified: `measure_sprites.py` 0 failing frames on all 10, 229 tests, both
  tsc configs, All-In Bay's River Bluff captured live in the dev game
  (crouch, dive, slide, land; no box).
- **Attack-special bug FIXED 2026-12-08 (on Galvin's "fix and deploy"):**
  keyboard and touch Attack set `punch` AND `kick`, so `pushCommands` added
  a `kick` token after `punch` and strict-order matching rejected every
  special ending in Attack (only Jump-ending ones worked). `pushCommands`
  no longer pushes a `kick` token (kicks aren't in the game; no special uses
  one). New test in `test/engine-fixes.test.ts` presses punch+kick for every
  Attack special. Real keyboard code driven through `step()` in Node: 9/31
  specials fired before the fix, 31/31 after.
- **Deployed 2026-12-08** (commit 827c611, `npm run deploy:cf -- game`, clean
  working folder) to brofighters.galvingames.workers.dev: live JS matches the
  build byte for byte, new sprite sheets served, `online-smoke.mjs` +
  `smoke:fight` PASS live. Not checked: a real phone or gamepad by hand.
- `rebuild_sprites.py review` crashes on `sp_w` (old backup JSON lacks it);
  `pack` works. Pre-existing.

## Update 2026-12-07: SPECIALS ARE TAPS, STRICT ORDER (deployed)

Galvin's call (phones can't hold block easily): specials no longer need block
HELD. Tap block, direction, attack/jump; the whole thing within 0.5s; exact
order with no extra taps between (block, up, up, attack does NOT fire).
Rule in **SPECIALS.md "Input format"**. Code: `matchSequence` / `pushCommands`
in `src/sim/step.ts` (`blockHeld` removed from `BufferedCommand`). Menu hint
in `index.html` updated.
- Verified: 229 tests (A3 block in `test/engine-fixes.test.ts` rewritten),
  both tsc configs, live keyboard check in the dev game (tap = special, double
  tap / stray tap / too slow = normal jump, holding block still works).
- Deployed on Galvin's yes to **brofighters.galvingames.workers.dev** (JS
  checked byte-for-byte; `online-smoke.mjs` + `smoke:fight` PASS live).
- **Game address moved outside this repo:** the Cloudflare account subdomain
  is now `galvingames` and Worker `play` was renamed `brofighters`;
  play.brofighters.workers.dev no longer resolves. `wrangler.jsonc` name is
  now `brofighters` (deploying as `play` failed: "play_Room already in use").
  Fixed 2026-12-08 on Galvin's yes: brofighters.pages.dev now forwards to
  the new address (`cloudflare/home/`), and the "Online play only works at"
  message (`GAME_ADDRESS`) names it. Invite links were never broken: they
  use the address the game is opened from. Checked live in real Chrome:
  pages.dev forwards, a room made there, its ?join= link joined in a 2nd tab.
  ONLINE.md / MOBILE.md updated; older HANDOFF entries keep the old address
  as history.
- Undoes Task 1's A3 "accidental specials" guard; the 0.5s + strict order is
  now the only guard.
- Risk to watch: phone D-pad diagonals (8 slices) can add a stray up/down tap
  while sliding to forward, which now breaks the sequence.

## Update 2026-12-07: INVITE LINKS DONE + deployed

Lobby has **Copy Invite Link (C)**: copies `<address the game is open on>/?join=CODE`
(phone: share sheet). Opening the link joins the room at once (saved name) or
shows "Join room CODE" with a name box. Spec: **ONLINE.md "Invite links"**.
Code: `src/net/onlineScreens.ts` (`openFromLink`, `copyInvite`, invite page),
`src/main.ts` (calls `openFromLink()` at start).
- Verified locally: copy, auto-join, name-box join, bad code -> "Room not
  found", phone share path (stubbed share). Live in real Chrome: "Link copied!"
  and the copied link joined room in a second tab. 225 tests, both tsc, both
  smoke scripts PASS.
- Not verified: a real phone's share sheet / WhatsApp link preview.

## Update 2026-12-07: ONLINE FIGHTS (phase 2) DONE + deployed

Host picks arena in the lobby -> Start Fight -> everyone in the room fights in
one shared match (server = referee running step() at 60/s, clients predict).
Details, files and how to test: **ONLINE.md "Phase 2"**.
- Verified: 225 tests (new `test/netplay.test.ts`), both tsc configs,
  `npm run smoke:fight` + `node scripts/online-smoke.mjs` PASS locally AND on
  play.brofighters.workers.dev (0 drift, 60 frames/s), two-tab browser test,
  couch play still fine. Deployed commit fd939a7.
- Not verified: real friends on separate PCs/phones, 8 at once, mobile data.
- Next: Galvin plays a real online fight with a friend and reports feel
  (input lag, snapping). Phase 3 (rejoin after a dropped connection) not built.

## Update 2026-12-07: fight music playlist DONE + deployed

Galvin asked for the RI anthem (YouTube instrumental he linked) + other songs,
~10 min, looping. Rules + track table in **AUDIO.md**.
- 5 fight songs, 9.9 min total, `public/assets/music/fight-*.ogg` (~7.6 MB):
  RI anthem remix (E major, 132 BPM), Recess Rumble, Canteen Chaos, Detention
  Showdown, Sports Day Sprint (originals). All rendered by
  `python scripts/make_music.py fight` (new song engine: `Sec`, `render_song`,
  `tune("E5:4 ...")`). Menu file NOT re-rendered.
- Anthem tune: YouTube audio downloaded to the session scratchpad on Galvin's OK,
  transcribed with Spotify Basic Pitch (scratch venv), cleaned to quarter notes +
  chords (`RI_ANTHEM_*`). Recording deleted, never committed. **Approximation —
  needs Galvin's ear.** Self-check: chord/melody match vs the original scored
  0.132 against 0.18 for scrambled versions (lower = closer).
- Player: playlist songs stream through an `<audio>` element; songs play back to
  back, list loops, each new fight starts on the next song (`fightIndex`).
  Debug: `__broMusicPlayer.debugSkipNearEnd()` jumps to a song's end.
- Verified in dev server: fight 1 = anthem, skip -> Recess Rumble, Esc -> menu
  theme, fight 2 -> Canteen Chaos, skips -> Detention -> Sprint -> anthem again.
  221/221 tests, tsc clean, build OK.
- Deployed to Cloudflare 2026-12-07 on Galvin's yes (clean worktree of 4bd33b2;
  the touch-button deploy had already uploaded the files). All 6 music files on
  play.brofighters.workers.dev match the repo byte-for-byte.
- Next: Galvin listens to the anthem remix and says which parts sound wrong.

## Update 2026-12-07: phone mode (touch controls) DONE + deployed

Built MOBILE.md's build brief; details in MOBILE.md "As built".
- `src/input/touchPad.ts` + `src/input/touch.ts`; touch pad = input source 200.
  Only on a touch phone (no fine pointer); `?touch=1/0` overrides, `?debug=1` panel.
- Verified in the browser pane (740x360 landscape, 375x812 portrait): rotate
  cover; buttons over the arena; direction+action together, D-pad slide,
  diagonals; Radio Yap's Guard+forward+Attack special fired (MP 100 -> 70);
  name typed in the real text field -> Create Room -> lobby; code typed
  lowercase -> JVNJ -> keyboard Go -> joined. PC view: no touch layer,
  keyboard play unchanged. 221/221 tests, both tsc configs clean.
- Online FIGHTS still don't exist (ONLINE.md phase 2), so on a phone,
  Start Game = touch pad as P1 vs an idle keyboard P2 (for trying the buttons).
- Not verified: fullscreen on a real Android, iPhone Safari fit, real thumbs.
- Deployed to play.brofighters.workers.dev 2026-12-07 (commit 2c0d6d2).
- Galvin asked for touch buttons left to right: Attack, Jump, Guard (a19c59e,
  in MOBILE.md). Deployed from a clean worktree of a19c59e because another
  session's fight-music work was uncommitted in the folder (one deploy briefly
  included it, then got replaced). Fight music (b9afcaf) is NOT live yet.

## Update 2026-12-07: menu music (BGM) DONE

Galvin approved background music. Rules + track list: **AUDIO.md** (retro
instrumentals, no vocals; national anthem dropped; RI anthem / RI songs for the
arenas wait on sheet music or MIDI from Galvin — Claude can't learn tunes by ear).
- `scripts/make_music.py` writes the tune as notes and renders
  `public/assets/music/menu-theme.ogg` ("Waiting for the Fight": E minor, 150 BPM,
  51.2 s; 12.8 s intro plays once, then 12.8 -> 51.2 s loops gaplessly).
- `src/audio/tracks.ts` (track list + loop points), `src/audio/music.ts`
  (Web Audio player). `main.ts`: plays on every screen except a fight, fades
  out when a fight starts; F2 or the top-right "Music: On" button mutes (saved).
- Debug: console `[music]` lines; `window.__broMusic` = live status + log.
- Verified in the dev server: locked until first click, decoded 51.200 s,
  plays on menu/character/arena screens, fades out in a fight, back on Esc,
  F2 mute label flips. Offline render in the browser: loop repeats bars 9-32
  sample-identical, not silent. 216/216 tests, both tsc configs clean.
- Not done: arena (fight) music.
- Deployed to Cloudflare 2026-12-07 on Galvin's yes, from a clean worktree of
  5a2af33 (another session had uncommitted work in this folder):
  play.brofighters.workers.dev serves menu-theme.ogg (checked byte-for-byte)
  and the music code.

## Update 2026-12-07: two new arenas — Atrium and Classrooms

Arena select now has 4 arenas: Raffles Institution, Raffles Junior College,
**Atrium**, **Classrooms** (list in `src/main.ts` `ARENAS`). Galvin's photos were
small (588x439, 718x474), so `scripts/upscale_arena.py` paints out screenshot UI
icons (Instagram arrow, Google Lens button), denoises, Lanczos-upscales and
stretches to 2400x1080 (same wide shape as the old arenas), then sharpens.
Originals kept in `art/arenas/<name>/<name>-original.png`.
- **Galvin wants them redone in the stylized style of the first two.** No image
  generator here, so ARENAS.md now holds the style rules + Nano Banana prompts.
  **Atrium stylized art swapped in** (1584x672, native size; `ASSET_VERSION`
  bumped to `atrium-art-20261207`), checked in a live match.
  **Classrooms stylized art swapped in** too (1584x672, `ASSET_VERSION`
  `arena-art-20261207`), checked in a live match. Deployed to Cloudflare
  2026-12-07 on Galvin's yes; both arena PNGs checked byte-for-byte on
  play.brofighters.workers.dev.
- Verified in the dev server: both show in the picker and behind a live match.
  tsc clean. No sim change, so tests not affected.
- Deployed to Cloudflare 2026-12-07 on Galvin's yes (`npm run deploy:cf -- game`),
  from a clean tree at 710910a, so the live site has the arenas AND Task 5's
  slower pace / guard break. Both arena PNGs checked byte-for-byte on
  play.brofighters.workers.dev; 215/215 tests green before deploying.

## Update 2026-12-07: TASKS.md Task 5 DONE (slower pace, commitment, guard break)

Slower walk/run/jump, longer punch startup/recovery, every attacking special
now has >= 14 ticks wind-up and >= 30 ticks recovery, dash-jump landing lock
6 -> 18, and a guard meter (40, drained by blocked damage, breaks into a
45-tick stun). All final numbers + the rules for retiming specials are in
BALANCING.md ("Pace and commitment", "Guard break").
- Data: `scripts/retime-task5.mjs` rewrote all 11 character JSONs (re-run
  safe). New frames: `sp_w` (wind-up in front of the leaping move-1s and
  Rising Fist, so the arc to the hit is unchanged), `sp_r` / `c1_r` (extra
  recovery that also cancels leftover forward speed). New frames were added
  to `scripts/sprite_manifests/*.json` with the same pose as their neighbour
  so a sprite rebuild keeps them.
- Engine: `constants.ts` (speeds, GRAVITY 0.6, GUARD_*), `types.ts`/`world.ts`
  (guard, guardRegenTicks), `step.ts` (regenGuard, guard drain/break in
  resolveHits, 45-tick minimum stun in applyHit).
- Dash-jump: kept speed 6.875 and raised the distance multiplier 1.5 -> 1.72
  so it still covers ~141 px (the old "1.25x faster" test rule is gone).
- Tests: new `test/task5.test.ts` (frame data, combo connects for all 11,
  whiffed specials punishable, guard rules; each guard rule was sabotaged in
  turn and a test failed every time). Two old tests updated: dash ratio, and
  the Task 4 MP check (three specials now leave 23 MP, so a 4th move-1 comes
  out; refill-during-specials is Galvin's call). 215/215 green, tsc clean.
- Live check (dev server, real key events): Baller Bin whiffed Market Crash
  facing away, Template Guy punched during the recovery: Bin 500 -> 494.
- Judgment calls to confirm with Galvin: Flash and River Bluff (no hit) got
  no wind-up, so Flash stays "instant"; River Bluff got 20 more recovery
  ticks.
- Follow-up same day: guard bar added to the HUD (amber, under the MP bar;
  `renderer.ts` drawHud, test in `test/renderer.test.ts`). Live-checked: a
  blocked combo drains it to near empty, releasing block refills ~half in 1 s.
- Deployed to Cloudflare 2026-12-07 on Galvin's "deploy" (game only, 216/216
  green): play.brofighters.workers.dev serves the Task 5 + guard-bar build (JS
  checked byte-for-byte). The music session's unsaved `public/assets/music/`
  was deleted from dist-cf before upload, so no music files are live.
- Note: dev server picks a free port and serves under `/brofighters/`
  (e.g. http://localhost:5175/brofighters/) — check `preview_logs`.
Next: TASKS.md has no Task 6 — Galvin playtests the new pace.

## Update 2026-12-07: TASKS.md Task 4 DONE (MP bar for specials)

Every fighter has `mp` (0-100, full at round start, +1 every 12 ticks, +3 when
a normal punch lands unblocked). Each special has `mpCost` in its JSON
(move 1/2/3 = 20/30/40, Yao's Flash + All-In Bay's River Bluff = 15, Rising
Fist = 20). Too little MP: the special input is thrown away and the button
does the normal punch/jump. HUD: thin blue MP bar under each health bar. Move
List shows "N MP" per move. Docs: SPECIALS.md (costs), BALANCING.md (knobs),
CHARACTERS.md (`mpCost` field).
- Code: `src/sim/constants.ts` (MP_*), `types.ts`/`world.ts` (mp, mpRegenTicks),
  `step.ts` (tryStartSpecial gate, regenMp, punch gain), renderer HUD,
  `main.ts` Move List. All 11 JSONs: only `mpCost` lines added.
- Tests: new `test/mp.test.ts` (42 tests; each MP rule was disabled in turn
  and a test failed every time). 114/114 green, both tsc configs clean.
- Live check (dev server, real key events as Pope): bar 99 -> 60 -> 33 -> 17
  over three specials. **Done-check gap:** a human chain takes ~2-3 s, refill
  puts back ~10-15 MP, so the 4th (20 MP) special still came out at ~20 MP.
  Frame-perfect chaining leaves 17 MP (4th refused) for 8 of 10 friends; Yao
  and All-In Bay spend only 75 on three moves so always get a 4th. Task 5's
  slower moves will make this worse. Offered pausing refill during specials;
  **Galvin said keep it as is** (2026-12-07) — rule written in BALANCING.md.
- Flagged: P2's health bar is light blue, close to the MP blue.
- Test harness note: the hidden preview pane runs rAF at ~2 fps, so key taps
  fall between frames. Overriding `window.requestAnimationFrame` with a 16 ms
  setTimeout in the page (harness only) makes it playable.
- Deployed to Cloudflare 2026-12-07 on Galvin's yes (`npm run deploy:cf -- game`):
  play.brofighters.workers.dev serves the MP build (JS checked byte-for-byte).
Next: Task 5.

## Update 2026-12-07: TASKS.md Task 3b DONE (sprite rebuild, other 8 characters)

Baller Bin, Dotard Yao, Radio Yap, Gastro Sian, Lossy, Lewd, Dentist Ivan and
All-In Bay rebuilt from their original art at one scale each, same script and
rules as 3a. All 10 friend characters now pass `scripts/measure_sprites.py`
(0 failing frames, feet on row 139 everywhere — Ivan no longer floats).
- New per character: `scripts/sprite_manifests/<char>.json` (+ `.packed.json`),
  rebuilt sheet in `public/sprites/`, backups in `art/<char>/*-before-rebuild.*`
  (Ivan's folder is `art/ivan/`). Only `spriteRect` values changed in the 8
  character files. `ASSET_VERSION` = `sprite-rebuild-3b-20261207`.
- `measure_sprites.py` gained a `lean` class (forward-leaning run / crouched
  stance, 75-112% of idle) so those frames are still size-checked.
- All-In Bay was rebuilt in full, not patched: his punches measured 52-79% of
  idle and his knockdown/hit frames were wrong picks (lying flat in mid-air,
  then a victory pose; crawling as "hit"), so "mostly fine" did not hold.
- Verified: 72/72 tests, tsc clean, and each character driven in the dev
  server with real inputs through `step()` + `Renderer` (idle, walk, run, jump,
  block, 3 punches, 2 specials, dash-jump, dash attack, hit, knockdown) —
  saved to `art/review/<char>-in-game.png`.
- For Galvin to look at: `art/review/<char>-before-after.png` (8 new ones).
- SPRITE_FIXES.md rewritten: now only the list of what needs new art (mainly
  walk/run cycles with both legs, jump poses, Ivan's run, Lossy's and Lewd's
  idle, the 10 special-3 moves) plus how the rebuild works.
- Deployed to Cloudflare 2026-12-07 on Galvin's yes (`npm run deploy:cf -- game`):
  play.brofighters.workers.dev now serves all 10 rebuilt sheets (checked
  byte-for-byte against `public/sprites/`). GitHub Pages deploys on push.
- Not done / flagged: SPRITE_PRODUCTION.md and
  `public/sprites/README.md` still describe the old fixed 96x148 grid. Sim
  hitboxes were not touched, so a few attack boxes may no longer line up with
  the new art (e.g. Radio Yap's X-Ray Burst hits above him, art fires forward)
  — Task 5 / playtest territory.
Next: Task 4 (MP bar), then Task 5. Never 4 and 5 at the same time.

## Update 2026-12-07: GitHub Pages publish fixed

It failed after wrangler was added: the workflow's Node 20 (npm 10) rejected the
lockfile written by this PC's npm 11. `.github/workflows/deploy.yml` now uses
Node 24; keep it in step with this PC's Node version.

## Update 2026-12-07: TASKS.md Task 3a DONE (sprite rebuild pilot) — APPROVED by Galvin

**Galvin approved both before/after pictures on 2026-12-07. Task 3b (the other
8 characters) is clear to start in its own session — Fable 5.2, high effort.**

Lawyer VD and Pope Benedict Max sheets rebuilt from the original art at one
scale per character, every pose re-picked by eye. New: `scripts/rebuild_sprites.py`
(cut + pack + before/after picture), `scripts/measure_sprites.py` (size/feet
check), `scripts/sprite_manifests/<char>.json` (the hand-written pose map).
Only `spriteRect` values changed in the two character files. `ASSET_VERSION`
bumped. Old sheets + old rects backed up in `art/<char>/*-before-rebuild.*`.
Measured: standing frames 89-102% of idle (Lawyer) and 92-102% (Pope), was
26-99%; feet on row 139 in every grounded frame. 72/72 tests, tsc clean.
Verified in the dev server: real inputs through `step()` + `Renderer`, frames
saved to `art/review/<char>-in-game.png`.
Review pictures: `art/review/lawyer-vd-before-after.png` and
`art/review/pope-benedict-max-before-after.png` (approved).
What still needs new art (mostly the Pope's walk/run/jump — too few poses in
the source) is listed at the top of SPRITE_FIXES.md, with the lessons for 3b.
Not done / flagged: the live sites still show the old sheets until a deploy;
SPRITE_PRODUCTION.md and the lower half of SPRITE_FIXES.md still describe the
old fixed 96x148 grid.
Next: Task 3b, then Task 4, then Task 5 — never 3b, 4 and 5 at the same time
(all three edit the character files).

## Update 2026-12-07: TASKS.md Task 2 DONE (drawing fixes)

`src/render/renderer.ts` + `index.html`: depth scaling removed, whole-pixel
draws, feet row `SPRITE_FEET_Y` = 139 sits on the floor (F1 boxes share the same
projection), sprite blinks while `invulnTicks > 0`, hint line updated.
New `test/renderer.test.ts`; 68/68 green, tsc clean, screenshot-verified at
back/middle/front.
Left for Task 3b: Dentist Ivan's art still hovers 4px (feet row 135, not 139).
Next: Task 3a / Task 4 per TASKS.md.

## Update 2026-12-07: real counter-hit + self-heal mechanics

The three moves that shipped simplified on 2026-07-10 now run their real
mechanics. Two new data-driven StateDef fields (`counter`, `heal` —
documented in CHARACTERS.md, values in SPECIALS.md and BALANCING.md):

- **Objection!** (lawyer-vd) is a pure counter stance again: absorbs any hit
  in its first 14 ticks (zero damage, can never kill the holder), punishes the
  attacker for 20, and cancels straight to idle. Its old whiff hitbox is gone.
- **Hotfix** (lewd) heals 50 HP; **Miracle Cure** (pope-benedict-max) heals
  75 HP, capped at max health. Both fire once at frame 1 of 3; both dropped
  their jab/damage hitboxes.
- Sim changes are confined to `src/sim/step.ts`, two type files and `world.ts`
  fighter init — renderer untouched. The `c1_*` frames now carry the real poses
  main mapped in `c08e809`; this PR changes behaviour only, not frames. New
  test file `test/counter-heal.test.ts` (7 tests).
- Rebased onto main's Task 1 engine fixes and the strict-tap special matcher:
  the counter intercept sits at the top of `applyHit(...)` and takes
  precedence over blocking and guard break; get-up invulnerability still
  protects (invuln victims are skipped before `applyHit`); the punish
  knockback replaces the attacker's x-speed like every other hit. Objection!,
  Hotfix and Miracle Cure fire under the new tap rule unchanged — their input
  sequences are plain block/direction/button triples, and the tests tap them
  through real `step()` calls. Suite: 233/233 green (this branch's 7 counter/
  heal tests adapted to the 50-tick special commitment — waits extended to
  match main's own specials tests).
- Rebased a third time onto `b7c57bf` (story mode S1–S8, teams, the multi-hit
  crowd rule, real special-3 art, and the kick-token matcher fix). The heal cap
  now reads the fighter's runtime `maxHealth` (character max × spawn
  healthScale, set in `createFighter`) instead of the static constant, so
  heals behave correctly under story-mode health scaling. Suite 334/334 green
  (main's ai/crowd-hits/stage/teams tests + this branch's 7). Heads-up:
  `npm run build`'s `tsc --noEmit` gate is red **on main itself** —
  `stage.test.ts` uses `.at` under `lib: ES2020` and `teams.test.ts` imports
  `node:fs`/`node:path` without `@types/node`. Pre-existing, untouched by this
  branch; `vite build` on its own is clean.

## Update 2026-12-07: TASKS.md Task 1 DONE (engine bugs + no auto-facing)

All six items shipped in `src/sim/` (step, types, world, constants, input):
- A1 momentum: ground attacks/specials start from a standstill
  (`stopMomentum`, before the move's own impulse); knockback replaces the
  victim's x-speed; `GROUND_FRICTION` 0.75 on the floor in hit/knockdown/KO/
  round-over. Side effect to know for Task 5/playtest: friction also applies
  in hitstun, so a normal punch now pushes back ~9–24px (was 36–144px).
- A2 no attack while airborne (punch needs grounded).
- A3 specials: `BufferedCommand.blockHeld`; final button must be pressed with
  block held. Rule written into SPECIALS.md.
- A4 `resolveHits` collects hits on pre-hit state, then applies → trades.
- A5 get-up timer counts only on the floor; new `invulnTicks` /
  `GET_UP_INVULN_TICKS` = 30 (Task 2 blinks the sprite off this field).
- Auto-facing deleted. Facing = last left/right pressed, frozen while blocking.
Tests: new `test/engine-fixes.test.ts` (19 tests; 16 fail on the old engine).
66/66 green, tsc clean. Verified live in the dev server (real key events):
walking punch moves 0px during the swing; KO'd body flew ~156px, slid ~18px,
stayed put until reset; opponent behind you no longer makes you turn.
Note: the dev server picks a free port — read the Vite log (was 5175 while the
tool reported 5176). Another session was editing package.json/.gitignore
(wrangler) at the same time — not touched here.
Next: Task 2 (drawing fixes) per TASKS.md.

## Update 2026-12-07: online play approved — PHASE 1 (rooms) LIVE

Galvin approved online play: up to 8 players/room, PC browser only, no installer,
Cloudflare Workers + Durable Objects free plan (like Jio Kaki). Full spec +
free-plan budget in **ONLINE.md**; CLAUDE.md scope updated to match.

- Galvin made a NEW Cloudflare account for Bro Fighters; addresses in ONLINE.md.
  Login done + both names claimed (brofighters subdomain, brofighters Pages);
  deploy rules in ONLINE.md. LIVE: current offline game at play.brofighters.workers.dev,
  brofighters.pages.dev redirects to it. Deploy = `npm run deploy:cf` (manual).
- Galvin then said start NOW (overrode "after bug fixes"). Phase 1 done + deployed:
  main menu "Play Online" (O) → name → Create Room / Join Room (4-letter code)
  → live lobby of up to 8 (names, bro picks, HOST tag, host passes on leave).
  Code: `src/net/` (protocol, client, onlineScreens), `src/server/` (Worker +
  Room Durable Object), small hooks in `src/main.ts`. Verified: 72 tests,
  both tsc configs, `scripts/online-smoke.mjs` 14/14 locally AND live,
  two-tab lobby screenshot locally, live lobby in Chrome.
- Phase 2 (online fights) DONE — see the newer update at the top. It runs step() in the Room,
  so the engine bug fixes (TASKS.md) flow into online automatically.
- Flagged, not done: portrait cutouts are ~17 MB of the 28 MB first download.

## Update 2026-12-07: full review — task list PROPOSED, nothing changed yet

Galvin reported: buggy, sprites unresponsive, inconsistent sprite size, moves
have no downside, game too fast vs LF2. Review done (code read, headless sim
probes, every sprite frame measured + eyeballed). **No code or art was
changed.** Awaiting Galvin's go on the list below. 47/47 tests + tsc green
before starting.

### A. Engine bugs (measured, no product decision needed)

- A1 **Momentum never stops.** `vx` is only reset in free-control states.
  Walk→punch slides 50px, run→punch 74px; a victim walking into a punch keeps
  drifting INTO the attacker; a knocked-down fighter is carried ~280px, much of
  it sliding flat on the floor; a KO'd body slid 835px to the arena wall.
  Fix: zero/decay x-speed on entering attack/hit, ground friction in
  `applyPhysics` for locked states and round-over.
- A2 **Attack in mid-air** plays the ground punch in the air, then stands in
  "idle" while falling (`handleFreeControl` punch check has no grounded test).
- A3 **Accidental specials.** `matchSequence` only needs block *tapped* within
  30 ticks: tap block, release, walk forward, punch → special fires. Fix:
  require block held when the final button is pressed.
- A4 **Player 1 wins every trade** — `resolveHits` applies hits in list order,
  so simultaneous punches only damage P2. Fix: collect hits, then apply.
- A5 **Knockdown**: 40-tick timer starts at the hit (includes air time), no
  get-up animation, no get-up protection.
- A6 **Feet float ~9px above the shadow** (renderer anchors the cell bottom;
  feet are at y=139 of 148). `special1` frames float a further ~14px.
- A7 **Depth scaling** draws fighters at 85%–115% depending on field position
  (35% bigger at the front) with nearest-neighbour resampling at fractional
  scales → size changes + pixel shimmer. LF2 has none. Remove (`depthScale`).
- A8 On-page hint still says "Special: block+back+jump" (stale).

### B. Pace / commitment (first-pass numbers, Galvin to confirm direction)

Current: every attack starts in 50–83 ms (specials 67 ms — same as a jab, 3x
damage + knockdown), special whiff recovery 300 ms, specials are free and
chain back-to-back every 0.45 s, block cuts all damage 80% forever.

- B1 Movement: walk 4.2→3.0, run 6.2→5.0, depth 2.6→2.0; floatier jump
  (air time 0.5 s → ~0.65 s, same height).
- B2 Commitment: specials wind-up → ~250 ms, whiff recovery → 500 ms+;
  punch startup 50→80 ms; finisher recovery longer.
- B3 Special cost: LF2-style MP bar (recommended) — specials cost MP, slow
  regen. NEEDS GALVIN'S DECISION.
- B4 Block downside: guard meter that breaks, and/or no blocking from behind.
- B5 Dash-jump landing recovery 0.1 s → ~0.3 s.
- B6 Auto-facing the nearest opponent (flips the fighter, changes what
  "forward" means) vs LF2 "face where you last pressed". NEEDS DECISION.

### C. Sprites

- C1 **Root cause of size changes is the packer, not the art.** Every
  character's frame heights are identical to Template Guy's for that frame
  (punch rows: 84/82/80/77/68/59/85/63/88/89 px vs idle 112) — each frame was
  squashed into Template Guy's silhouette box, so an upright pose shrinks to
  50–75%. The source sheets in `art/<char>/` show the character at a
  consistent size. Fix: re-pack from source at ONE scale per character. No new
  art needed for most frames. (SPRITE_FIXES.md understated this — e.g. it
  calls Radio Yap clean; his punch3 shrinks to 53%.)
- C2 Wrong frames wired: Lawyer "run" is a gavel lunge; Pope and Ivan
  walk/run alternate two sizes every step (strobe); Pope hit0 is a glowing
  book with no character; Yao block is an attack pose; knockdown flying frames
  are thumbnails (10–15% of idle area) on most sheets. Re-pick during C1.
- C3 After C1/C2, regenerate only what is truly missing (10 move-3 specials,
  get-up, extra block frames) — prompts in SPRITE_FIXES.md.
- C4 Quality ceiling: All-In Bay (drawn against Template Guy's pose rows) is
  the most consistent friend sheet; that workflow is the upgrade path if C1
  still looks muddy.

Recommended order: A → C1/C2 → B → playtest.

### Decisions + next step (2026-12-07, later)

Galvin decided: **MP bar for specials = yes; remove auto-facing = yes.** Both
are written into CLAUDE.md ("Combat feel rules"). The work is split into six
tasks with full briefs, model and effort per task in **TASKS.md**. Galvin runs
each in its own session with the prompt "Do Task N in TASKS.md…". Guard break
(TASKS.md Task 5 item 5) is Claude's default pick for the block downside —
Galvin has not explicitly confirmed it. Nothing is implemented yet; the Status
checklist at the bottom of TASKS.md is the source of truth for progress.

## Update 2026-07-13: sprite audit + fix prompts

Full pixel-scan of all 11 sheets (bounding boxes, feet baselines, alpha).
Results + ready-to-paste ChatGPT regeneration prompts live in
**SPRITE_FIXES.md**. Headlines:

- Root cause of "weird sizes during moves": action frames were generated as
  zoomed-out scenes — character shrinks to 40-70% (or is absent entirely,
  e.g. Lawyer VD's special actives are a character-less purple effect;
  yao/lewd/bin jump3 are blobs with no person).
- Alpha channels are clean (0% fringing) — "transparency" complaints are
  missing/wrong content, not bad alpha.
- Dentist Ivan floats 4-10px above the shared feet baseline (y=139) —
  fixable programmatically, offered, not yet done.
- Clean sheets: radio-yap, all-in-bay, template.
- Workflow agreed: Galvin generates frames with ChatGPT using the prompts,
  drops PNGs in art/incoming/<char-id>/, and a session normalizes/packs them
  (96x128, feet baseline, size check vs idle).

Offered but NOT yet applied (awaiting Galvin): Ivan baseline shift; stopgap
retargets of blob frames (yao/lewd/bin jump3 etc.) to good neighbors.

## Update 2026-07-12: Move List screen + no-back specials

- Main menu gained a third button "Move List" (hotkey M): browse every
  fighter's 3 specials with portrait + plain-language inputs, arrows to flip
  characters. Could not be screenshot-verified (preview tab reports hidden →
  rAF never fires); layout hand-checked, tsc + 47 tests green. Galvin should
  eyeball it once.
- Galvin narrowed the special format: **`back` is banned** — specials are
  `block + forward/up/down + attack/jump` (6 combos). Rising Fist →
  block+up+jump; River Bluff → block+down+jump. SPECIALS.md + CLAUDE.md
  updated; specials test derives inputs from data so it auto-covers this.

## Where the project is

Milestone 1 is playable: 11 characters (10 friends + Template Guy), 2 keyboard
players, 2 arenas, punch combo + block + dash-jump + **3 specials per character**
(block + direction + attack/jump — see SPECIALS.md). Deployed to GitHub Pages
under the `/brofighters/` subpath.

## What happened this session (2026-07-10)

Implemented all 30 specials from SPECIALS.md (3 per character x 10 friends;
Template Guy keeps his single Rising Fist as the dev reference, unchanged).

- Each character now has `special1`/`special2`/`special3` states, each wired to
  its own `block + direction + attack-or-jump` input sequence.
- Move 1 reuses the existing 3-frame special art, retuned per character. Move 2
  reuses the 6-frame dash-attack art on **new frame IDs** (kept separate from the
  dash-jump attack's own frames so tuning one can't affect the other). Move 3
  ("needs art" in SPECIALS.md) ships on placeholder frames — same colored-box
  fallback the renderer already uses for characters with no sprite sheet.
- Damage/hitstun/knockback tuned against the existing punch scale (6/7/12) and
  old special (16). Two utility moves (Yao's Flash, All-In Bay's River Bluff) do
  zero damage — pure repositioning.
- 3 moves (Lawyer's Objection!, Lewd's Hotfix, Pope's Miracle Cure) were designed
  around mechanics the sim doesn't have (counter-hit, self-heal) — shipped as
  plain attacks instead so nothing blocked on new engine work. Detailed in
  SPECIALS.md under "Simplified on implementation."
- New test: `test/specials.test.ts` — fires every one of the 31 specials (30 new
  + Rising Fist) through its actual input sequence and asserts it lands (or,
  for the 2 utility moves, deals zero damage and returns to idle cleanly).
- Verified visually in-browser: placeholder-art move renders as a colored box
  (not broken/invisible), River Bluff's hop-back-then-lunge reads correctly.

All 47 tests pass, `tsc --noEmit` clean.

## What happened the previous session (2026-07-09)

Deep bug-fix pass on characters/sprites. All 11 character JSONs share the same
frame map (they were cloned from `brawler.json`), so fixes were scripted across
all of them:

1. **Block showed attack art** — `block0` pointed at sheet row 11 col 4 (each
   character's dash-attack art). Now points at row 14 col 0, the real
   Block/Defend art.
2. **Knockdown looped forever / froze mid-air** — knockdown & jump are now
   `loop:false`; engine change in `advanceAnimation` (`src/sim/step.ts`): a
   finished non-looping state with no `next` **holds its final frame**.
   Also: `step()`'s round-over branch now keeps advancing animations so the
   loser finishes falling instead of freezing mid-pose.
3. **Dash-jump air loop showed a ground-impact frame** — `doubleJumpDash` now
   loops dj_0..dj_2 only.
4. **Special borrowed dash-attack art for its tail** — `special` state is now
   sp_0..sp_2 only (sp_2 extended to 18 ticks for recovery).
5. **Hit-freeze ate button presses** — `prevInput` no longer updates during
   hitstop, so presses during the 3-tick freeze register when it ends.
6. **Blocked-hit pushback did nothing** — now applied to position directly.
7. Brawler portrait path pointed at a nonexistent file — set to null.

Tests: `test/animation-hold.test.ts` added (KO'd fighter holds ground frame,
jump holds fall frame). All 16 tests pass, `tsc --noEmit` clean.

Also this session: **SPECIALS.md** created — the special-move input format
(block + direction + attack/jump) and 3 recommended moves per character,
awaiting Galvin's approval. CLAUDE.md references it.

## Known issues / flagged, not fixed

- **Gamepads never join a match** — `ensureDefaultRoster()` in `src/main.ts`
  filters to keyboard sources only, and character select only supports 2
  players. Milestone 1 item 6 (Gamepad API players) is NOT actually done.
- Dash-jump attack (`dja_1`) does 50 damage vs punches at 6-12 — likely too
  strong; balance pass pending (BALANCING.md). The new specials deliberately do
  NOT copy this number (biggest new hit — All-In Bay's All-In — is 28).
- 10 characters now have "move 3" specials rendering as colored placeholder
  boxes (no real sprite art yet): Bin's Market Crash, Yao's Rage Quit, Radio
  Yap's Full Body Scan, Gastro Sian's Probe Launch, Lawyer's Objection!,
  Lossy's Moon Shot, Lewd's Hotfix, Pope's Miracle Cure, Ivan's Anaesthesia,
  All-In Bay's River Bluff. New sprite rows would replace these.
- 3 moves originally shipped as simplified versions of their design (the sim
  had no counter-hit or self-heal system yet) — **fixed 2026-12-07**, the real
  mechanics are live; see SPECIALS.md "Simplified on implementation".
- `preview_screenshot`/rAF don't work in the headless preview tab; verify via
  the sim harness pattern (drive `step()` + renderer manually via
  `preview_eval`, POST canvas to a local receiver).

## Update 2026-07-10 (later): balance touch-up + Level 1-1 design

- Dash-jump attack damage capped 50 → 20 in all 11 character JSONs (was the
  last damage outlier). `test/determinism.test.ts` now reads that value from
  character data instead of hardcoding it. 47/47 tests pass.
- **LEVEL-1-1.md written and approved by Galvin** — full spec for a co-op
  (up to 2 players) beat-em-up stage: waves of RI-uniform student baddies,
  prefect elite, teacher mini-boss, deterministic input-driven AI, stage
  scripts as JSON data. **Design only — Galvin wants a different session/model
  to code it.** CLAUDE.md scope updated to match (stage mode moved from
  "do not build" to "design approved, build when told").
- Balance status: all 30 specials + punches are first-pass consistent and
  test-verified to land; real tuning waits for human playtest (BALANCING.md).

## Next steps (in order)

1. Implement LEVEL-1-1.md when Galvin gives the go (any session — the spec is
   self-contained; follow its architecture rules exactly).
2. Playtest the 30 new specials, tune numbers in a BALANCING.md pass.
3. Commission/draw sprite art for the 10 "move 3" placeholder specials +
   the 3 enemy types (art briefs in LEVEL-1-1.md).
4. ~~If wanted: real counter-hit (Objection!) and self-heal (Hotfix, Miracle
   Cure) mechanics~~ — **done 2026-12-07** (see update at top).
5. Gamepad roster support (fix `ensureDefaultRoster` + N-player select).
