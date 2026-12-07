# TASKS.md — fix list from the 2026-12-07 review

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
