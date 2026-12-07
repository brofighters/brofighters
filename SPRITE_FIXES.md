# SPRITE_FIXES.md — sheet audit results & regeneration prompts

_Audit run 2026-07-13: every cell of all 11 sheets was pixel-scanned (bounding
boxes, feet baselines, alpha quality) and the flagged frames visually inspected._

## Task 3a result (2026-12-07): Lawyer VD and Pope Benedict Max rebuilt

Both sheets were re-cut from the original art at **one scale per character**
and re-mapped pose by pose. The sections further down were written before this
and are out of date **for these two characters only**; they still stand for the
other eight until Task 3b.

Look at these to judge the result:

- `art/review/lawyer-vd-before-after.png`, `art/review/pope-benedict-max-before-after.png`
  — every animation, old sheet above new sheet, same pixels the game draws.
- `art/review/<char>-in-game.png` — frames captured from the running game
  (real key inputs through the engine and the renderer).
- `art/review/<char>-source-poses.png` — the original art with every pose that
  is used, boxed and named.

Measured (`python scripts/measure_sprites.py lawyer-vd pope-benedict-max`):

| | Before | After |
| --- | --- | --- |
| Lawyer: height of standing frames vs idle (walk, run, punches, specials) | 46%-99% | 89%-102% |
| Pope: same | 26%-99% | 92%-102% |
| Feet line on grounded frames | specials drawn 14-17px above the floor | row 139 on every one |
| Frames with no character in them | Lawyer special + dash-attack actives, Pope hit | none |

Lawyer idle is 112px (head top row 28, feet row 139). The Pope's head sits
under his mitre: mitre tip on row 4, feet on row 139 — that is the largest he
can be, because a cell only has 139 rows above the floor line.

### How the rebuild works (read before Task 3b)

- `python scripts/rebuild_sprites.py poses <char>` — numbered map of the source art.
- `python scripts/rebuild_sprites.py all <char>` — builds the sheet, writes the
  `spriteRect` values into the character file (nothing else in it changes) and
  writes the before/after picture.
- `python scripts/measure_sprites.py <char>` — the size/feet check; exits with
  an error if any frame fails.
- Each character has one hand-written file, `scripts/sprite_manifests/<char>.json`:
  which box of the source is which pose, and which pose each frame uses. The
  script's header explains every field. Needs Python with Pillow, numpy, scipy.
- The rebuilt sheets no longer use the old fixed grid of 96x148 cells in 21
  rows. Cells are still 148 tall with the floor on row 139, but a pose with a
  wide effect gets a wider cell (centred on the body), and identical poses are
  stored once.

Lessons from the pilot:

1. **Check the source for rows drawn at different sizes before choosing the
   idle.** The Pope's top row (the "standing" poses) is drawn about 10% bigger
   than every other row. Using it as idle would have made him shrink the moment
   he moved. His idle now uses the two finger-raised poses from the bottom row,
   which match the walk and attack rows. The top row is not used at all.
2. **Flood-fill leaves black in enclosed gaps** (between an arm and the body,
   inside a halo). These cannot be removed by rule without eating eyes, so each
   one is named in the manifest (`holes`). Five on the Pope, none on the Lawyer.
3. Glowing effects drawn with a dark smudge around them leave a dirty rim; the
   manifest's `trim` option peels it (used once, Pope's glowing book).
4. Ground dust drawn under a pose looks wrong when that pose is used in the
   air; `erase` removes it (two Lawyer frames).

### Needs new art (these two characters)

Every frame now shows the whole character at the right size, but the source
art does not contain enough distinct poses for some animations, so poses are
repeated. In order of how much it shows in play:

**Pope Benedict Max**
- **Walk (6 frames)** — the source has only 2 walking poses and both have the
  legs in the same position, so he glides. Needs a real walk cycle.
- **Run (8 frames)** — same problem, 2 poses.
- **Jump (4 frames)** — one pose (leaping with the book raised) is held for the
  whole jump. Needs rise, peak and fall.
- **Idle (3 frames)** — no neutral standing pose exists at the right size; idle
  is him wagging a raised finger. Fine in character, but a plain standing idle
  would be better.
- **Divine Diagnosis (special 1)** — the move is "pillar of light above him".
  The only pillar-of-light drawing is a full scene with a tiny Pope, which
  cannot be used. It currently plays arms open → glowing book → finger raised.
- **Punch wind-ups** reuse the hand-on-chin "pondering" pose.
- Block is a single pose (crouched forearm guard).

**Lawyer VD**
- **Run (8 frames)** — only 3 running poses in the source (two push-offs and
  one mid-stride). Sizes are right, but it is a short loop.
- **Jump (4 frames)** — no peak or falling pose; it uses the leap pose, then
  the mid-stride running pose.
- **Dash-jump (3 frames)** — one pose (sprint lean) held.
- **Hit (2 frames)** — one flinch pose used for both.
- **Walk (6 frames)** — 4 poses; works, the briefcase swings front to back.
- Block is a single pose (briefcase shield).

**Both**: special 3 (Objection! / Miracle Cure) is still the coloured
placeholder box, untouched as instructed. The Lawyer's source has an unused
"pointing with purple scales emblem" pose that would suit Objection!.
Get-up poses exist in both sources but the game has no get-up animation yet.

## The three problems, in plain language

1. **The character changes size mid-move.** For "action" frames (jump peaks,
   punch actives, specials), the image generator drew a zoomed-out action
   *scene* — small character plus big effects — instead of the same-size
   character in a new pose. The game draws every frame at the same scale, so
   the fighter visibly shrinks to 40-70% for a few frames and pops back.
2. **"Transparent parts."** Two causes: (a) some frames contain **no character
   at all** — just an effect splat or debris — so the fighter blinks out
   of existence for those frames; (b) effect streaks are chopped off at the
   frame edge, leaving hard cut lines. (Good news: the alpha channels
   themselves are clean — 0% semi-transparent fringing measured on all sheets.
   The problem is missing/wrong content, not bad transparency.)
3. **Not enough frames.** Block is a single pose on every sheet, there is no
   get-up or victory animation, and the 10 "move 3" specials have no art at
   all (currently colored boxes).

One more, invisible until you look for it: **Dentist Ivan floats.** His feet
baseline sits 4-10px higher than every other character (art bottom at y=129-135
in the cell vs the standard 139). This one I can fix programmatically by
shifting his art down — no regeneration needed.

## Exact broken frames per character (P0 — regenerate these first)

Verified visually, not just by the scanner. Row/col are 0-indexed cells on the
sheet (each cell 96x148).

| Character | Frame(s) | What's wrong |
| --- | --- | --- |
| Dotard Yao | Jump r5c2, r5c3 | c2: character shrunk ~50% behind a data-stream effect; c3: tiny ~34px blob, no real character. c3 is the held falling pose, so he shrinks then almost vanishes mid-air. |
| Lewd | Punch2 r9c1 | The active hit frame of his combo — character drawn at ~60% size, so he shrinks mid-punch. |
| Lewd | Jump r5c3 | Effect debris only, no character (held falling pose). |
| Pope Benedict Max | Special r12c0 | The special's windup frame shows him **lying flat on the floor** — wrong pose entirely. |
| Pope Benedict Max | DashAtk r11c0-c4 | Cells contain mini-scenes with two small overlapping figures instead of one full-size pose. |
| Baller Bin | Jump r5c3 | Oil-splat blob, no character (held falling pose). |
| Baller Bin | DashAtk r11c1 | Mostly empty; small debris + partial figure. |
| Lawyer VD | Special r12c1, DashAtk r11c1 | **Character completely absent** — just a floating purple scales-of-justice effect. He vanishes during Verdict Dealer/Subpoena actives. |
| Lawyer VD | Jump r5c2, r5c3 | c2: buried in purple effect; c3: face-down defeated pose used as the falling frame. |
| Lossy | Jump r5c2 | Him posing beside a gold stock chart — a scene, not a jump pose. |
| Gastro Sian | DashAtk r11c1 | Character shrunk to ~70%. |
| Dentist Ivan | (whole sheet) | Floats 4-10px above the ground line — **I fix this in code, skip regeneration.** |

Clean sheets needing no P0 work: **Radio Yap, All-In Bay, Template Guy.**

Secondary (P1, cosmetic): effect streaks clipped at cell edges on Lewd, Pope,
Yao, Ivan (punch/dash/special rows). Looks scruffy but doesn't break gameplay
readability. Regenerate opportunistically with the same prompts below.

## Why the prompts below are written the way they are

The failures all trace to the generator treating a frame as an *illustration*
instead of a *sprite*. Every prompt therefore hammers five rules:

1. One full-body character per image, ALWAYS the same size (attach the idle
   frame as the size/style reference every single time).
2. The pose changes; the camera never does. No zooming out for drama.
3. Effects are garnish attached to the character, never a replacement for the
   character, and must fit fully inside the canvas with margin.
4. Transparent background, nothing else in the scene: no ground, no shadow,
   no props that aren't held, no text, no borders.
5. Character faces RIGHT.

## Master prompt template (copy-paste into ChatGPT)

Attach the character's **idle frame** (I can export crisp idle PNGs for each
character on request — ask me for "reference exports") plus this text, filling
the [BRACKETS]:

```
Create ONE sprite frame for a 2D fighting game, as a PNG with a fully
transparent background.

Reference image attached: this exact character, art style, and SIZE. Your
output must show the SAME character at the SAME scale — same head-to-body
ratio, same total height. Do not zoom out, do not shrink the character to fit
effects in.

Pose for this frame: [POSE DESCRIPTION]

Rules:
- Exactly one full-body character, facing RIGHT, centered horizontally.
- Feet at the bottom quarter of the image (standing baseline), unless the pose
  is airborne or on the ground.
- Any effect (energy, motion streak, object) must be small, attached to the
  character, and fully inside the image with clear margin from every edge.
- Transparent background. No floor, no shadow, no scenery, no text, no frame,
  no border, no grid.
- Match the reference's chibi proportions, clean outlines, and cel shading
  exactly.
```

After generating, drop the PNGs into `art/incoming/<character-id>/` with any
filename that says what it is (e.g. `jump3.png`). **I do the rest
programmatically** — downscale to 96x128, align feet to the baseline, verify
the size against the character's idle, and pack into the sheet. Do not try to
resize or pack them yourself.

## Per-character pose prompts (P0 fixes)

Use the master template; these are the [POSE DESCRIPTION] lines.

**Dotard Yao — Jump frames 3 & 4** (attach yao idle)
- jump2: "At the top of a jump: knees tucked up, arms slightly out for balance, hair lifted. A few tiny cyan pixel-sparks around his hands only."
- jump3: "Falling: legs extended down and slightly apart, arms raised loosely above shoulders, jacket flaring up."

**Lewd — Punch2 active & Jump fall** (attach lewd idle)
- p2_1: "Mid straight cross-punch with the rear hand, full extension toward the right, front foot planted, slight lean forward. A small cyan spark at the fist only."
- jump3: "Falling: body upright, knees bent, one arm up one arm out, hoodie strings flying up."

**Pope Benedict Max — Special row (3 frames) & Dash attack row (up to 6 frames)** (attach pope idle)
- sp_0: "Windup: standing, both arms raised to the sky holding a glowing bible, head tilted up, robe billowing."
- sp_1: "Casting: one palm thrust forward at chest height, a compact column of golden light around the forearm only."
- sp_2: "Follow-through: arm lowered halfway, faint golden sparkles fading around the hand."
- dashAtk 0-5: "A 6-pose sequence of a charging shoulder-rush: (1) lean-in start, (2) full sprint lean, (3) shoulder impact pose with small golden burst at the shoulder, (4) arms swinging through, (5) braking with robe swirling, (6) upright recovery." (Generate as 6 separate images with the template, one pose each.)

**Baller Bin — Jump fall & Dash attack active** (attach bin idle)
- jump3: "Falling: knees tucked, one hand holding his cap, jacket flapping upward."
- dashAtk1: "Running low alongside a rolling oil barrel, both hands pushing it, body fully visible at normal size, barrel no taller than his chest."

**Lawyer VD — Special active, Dash attack active, Jump peak & fall** (attach lawyer idle)
- sp_1: "Slamming a gavel forward two-handed at chest height; a SMALL purple glow around the gavel head only — the lawyer stays the main subject."
- dashAtk1: "Lunging forward thrusting a folded document like a sword; small purple trail behind the document only."
- jump2: "At the top of a jump: knees bent, one arm holding his briefcase tight, tie flying."
- jump3: "Falling: upright, legs slightly apart, free arm raised, suit jacket flaring."

**Lossy — Jump peak** (attach lossy idle)
- jump2: "At the top of a jump: knees tucked, one fist raised triumphantly, cap brim lifting."

**Gastro Sian — Dash attack active** (attach gastro idle)
- dashAtk1: "Lunging forward at full body size whipping a coiled black endoscope cable forward; the cable stays thin and inside the frame."

## P1 — the 10 missing "move 3" special animations (see SPECIALS.md)

Each needs 3 frames (windup / active / recover) with the master template.
One-line themes — expand each into 3 pose lines when generating:

| Character | Move | Theme |
| --- | --- | --- |
| Baller Bin | Market Crash | slams barrel down, small oil shockwave at his feet |
| Dotard Yao | Rage Quit | smashes a keyboard down, small lightning burst both sides |
| Radio Yap | Full Body Scan | raises an X-ray panel, brief radiation pulse ring around him |
| Gastro Sian | Probe Launch | leaping lunge leading with the scope |
| Lawyer VD | Objection! | points skyward dramatically, small "!" energy flash above |
| Lossy | Moon Shot | rocket-boosted rising uppercut, small flame at the fist |
| Lewd | Hotfix | rapid keyboard-jab straight ahead, tiny code glyphs at impact |
| Pope Benedict Max | Miracle Cure | quick prayer clasp, then radiant palm strike |
| Dentist Ivan | Anaesthesia | sprays a small numbing mist cloud ahead of him |
| All-In Bay | River Bluff | ducks low, hops back, then springs forward low to the ground |

## P2 — more frames for existing actions (nice-to-have, not broken)

### The LF2 hit-reaction set (important: this is LINEAR, not exponential)

LF2-style games do NOT have victim art per attack — each character has one
small fixed set of hurt reactions, and every attack in the game triggers one
of them (the attack data picks which; physics does the rest). Adding a new
attack never requires new victim sprites. The full set per character:

| Reaction | Status | Frames needed | Pose prompt seed |
| --- | --- | --- | --- |
| Light hit flinch | HAVE (2) | 0 | — |
| Heavy hit recoil | missing | 2 | "staggering backward, head snapped back / doubled over clutching stomach" |
| Air hit (juggled) | missing | 2 | "knocked upward mid-air, body arched back, limbs flailing" |
| Fly back + land flat | HAVE (5) | 0 | — |
| Get up | missing | 2 | "pushing off the ground with one hand / rising to a crouch" |

That's ~6 frames per character for complete LF2 reaction fidelity. The sheet
layout already reserves rows for them (Air Hit r13, Heavy Hit r16, Get Up
r18) — they're empty on every character sheet today. Frozen/burning-style
status looks (if ever wanted) should be renderer color tints over normal
poses, not per-character art.

Wiring heavy-hit/air-hit into the engine once art exists is a small data+sim
addition (a `reaction` field on hitboxes picking which hurt state to enter).

### Other extra frames, in priority order

1. **Block**: 2 more frames — block-enter (arms coming up) and block-hit
   (guard flinch). Currently a single static pose.
2. **Get up / Heavy hit / Air hit**: see the reaction table above.
3. **Victory**: 2 frames (pose + loop) for the round-over screen.

Walk (6), run (8), idle (3), knockdown (5) have enough frames — don't redo them.

## What I can fix in code right now (no art needed) — ask me

- Shift Dentist Ivan's art down to the standard baseline (kills the floating).
- Stopgap-retarget the blob/wrong frames (e.g. point yao/lewd/bin `jump3` at a
  good neighboring frame) so nobody vanishes mid-jump while you generate
  replacements.
