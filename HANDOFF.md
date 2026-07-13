# HANDOFF.md — session state

_Last updated: 2026-07-13_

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
- 3 moves shipped as simplified versions of their original design (no
  counter-hit or self-heal system exists in the sim yet) — see SPECIALS.md
  "Simplified on implementation" for exactly which moves and what changed.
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
4. If wanted: real counter-hit (Objection!) and self-heal (Hotfix, Miracle
   Cure) mechanics — small, contained sim additions, currently deferred.
5. Gamepad roster support (fix `ensureDefaultRoster` + N-player select).
