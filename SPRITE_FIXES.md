# SPRITE_FIXES.md — what still needs new art

_Rewritten 2026-12-07 after the sprite rebuild (TASKS.md Task 3a + 3b). The old
audit of broken frames is gone because those frames are fixed; this file now
lists only what the original art does not contain._

## Where things stand

All 10 friend characters were re-cut from their original art at **one size per
character** and re-mapped pose by pose. No frame shrinks, floats or shows an
effect with no character in it any more. Template Guy was not touched.

Check (`python scripts/measure_sprites.py bin yao radio-yap gastro-sian lawyer-vd lossy lewd pope-benedict-max dentist-ivan all-in-bay`)
passes with 0 failing frames. Height of the standing frames (idle, walk, run,
punches, block, hit, specials) compared with the idle pose:

| Character | Before | After | Feet line before | Feet line after |
| --- | --- | --- | --- | --- |
| Baller Bin | 54-100% | 84-101% | 122-139 | 139 |
| Dotard Yao | 55-100% | 68-100% | 122-139 | 139 |
| Radio Yap | 40-100% | 86-100% | 122-139 | 139 |
| Gastro Sian | 56-100% | 89-101% | 122-139 | 139 |
| Lossy | 56-100% | 76-100% | 122-139 | 139 |
| Lewd | 43-100% | 75-104% | 122-139 | 139 |
| Dentist Ivan | 59-100% | 80-100% | 129-137 (floating) | 139 |
| All-In Bay | 56-100% | 80-106% | 122-139 | 139 |
| Lawyer VD (3a) | 46-99% | 88-100% | 122-139 | 139 |
| Pope Benedict Max (3a) | 26-99% | 82-102% | 122-139 | 139 |

The low end of "After" is a real crouch or lunge drawn that way in the original
art (a low dash, a kneeling landing), with the head the same size as in idle.
The low end of "Before" was the whole character shrunk.

Pictures to look at, per character, in `art/review/`:

- `<char>-before-after.png` — every animation, old sheet above new sheet.
- `<char>-in-game.png` — frames captured from the running game (real inputs
  through the engine and the renderer), on the school arena.
- `<char>-source-poses.png` — the original art with every pose that is used,
  boxed and named.

## Needs new art

Every frame now shows the whole character at the right size, but the original
drawings do not contain enough different poses for some animations, so poses
are repeated or borrowed. Listed per character, most visible in play first.
"Frames" is how many the game plays for that animation.

### On almost every character

- **Walk and run cycles.** The originals draw every stride with the *same* leg
  in front, so a loop reads as a shuffle rather than left-right-left. A real
  cycle needs strides on both legs. Affects everyone except All-In Bay and
  Radio Yap (Radio Yap's are passable).
- **Jump (4 frames: take-off, rise, peak, fall).** Most originals have one
  jump pose, held for the whole jump.
- **Special 3** — no longer the coloured placeholder box (fixed 2026-12-08,
  see "Special 3" at the bottom). It uses poses that already exist in each
  original, so several are borrowed from other moves; new art would still
  make them better.
- **Block** is a single pose on everyone (2 more frames wanted: arms coming up,
  guard flinching when hit).

### Baller Bin

- **Jump** — no jump pose exists; he uses running poses in the air.
- **Run (8) and walk (6)** — same-leg strides (see above).
- **Crude Roll (special 2)** — no drawing of him with the barrel rolling away.
  It plays: grips barrel, shoves barrel, lunges with no barrel. (Drawings of
  the rolling barrel on its own exist but have no Bin in them.)

### Dotard Yao

- **Walk (6)** — 3 poses, same leg. **Jump** — one pose.
- **Knockdown** — no lying-on-his-back pose; he falls backwards, then is shown
  face down.
- **Punch wind-ups** all reuse the "mouse raised" pose.
- Dash-jump and Flash (special 2) share the same pixel-dash pose.

### Radio Yap

- **X-Ray Burst (special 1)** — the move hits *above* him, but the only beam
  drawing fires *forwards*. Needs him firing the beam upward.
- **Knockdown** — one flying pose used for both flying frames.

### Gastro Sian

- **Walk (6)** — 2 stride poses and 2 passing poses.
- **Knockdown** — one flying pose used for both flying frames.
- Otherwise the best-covered sheet after Radio Yap.

### Lossy (only 25 drawings in the original)

- **Idle (3)** — one standing pose, so he stands perfectly still.
- **Walk (6)** — 2 poses. **Run (8)** — 3 poses. **Jump** — one pose.
- **Knockdown (5)** — one falling pose, and no lying-flat pose at all: he ends
  face down on his hands and knees.
- **Punches** — the props swap between frames (briefcase, dumbbell, kettlebell)
  because the wind-up and recovery poses hold different things.
- **Dash-jump** — he runs in the air; the dash attack reuses his normal punch.

### Lewd

- **Idle (3)** — one pose. The original's top row of standing poses is drawn
  about 10% bigger than everything else, so it could not be used.
- **Walk (6)** — 3 poses, same leg. **Jump** — one pose.
- **Knockdown** — no lying-on-his-back pose (shown face down).
- **Force Push (special 2)** reuses the block pose (hex shield).
- **Punch wind-ups** all reuse the "fist raised" pose.

### Dentist Ivan (only 23 drawings in the original)

- **Run (8)** — there is no running pose at all. He alternates a walking
  stride with a low stance.
- **Idle (3)** — one pose. **Walk (6)** — 3 poses. **Jump** — one pose.
- **Hit (2)** — one pose, and its impact flash is drawn on his back.
- **Knockdown (5)** — one falling pose, then lying face down.
- **Extraction (special 2)** — the move is a rising uppercut; there is no
  uppercut pose. It plays: drill wind-up, then the blue power-up aura.
- Dash-jump and Root Canal (special 1) share the same dash pose.

### All-In Bay

- Nothing missing — he was drawn pose-for-pose against Template Guy, so every
  animation has its own drawings. His originals are small (81px tall, enlarged
  to 112px), so he is a little softer than the others. His old knockdown (lying
  flat in mid-air, then a victory pose) and hit (crawling) frames were wrong
  picks and are fixed.

### Lawyer VD (from Task 3a)

- **Run (8)** — 3 running poses. **Jump (4)** — no peak or falling pose.
- **Dash-jump (3)** — one pose held. **Hit (2)** — one pose.
- **Walk (6)** — 4 poses; works.

### Pope Benedict Max (from Task 3a)

- **Walk (6)** and **run (8)** — 2 poses each with the legs in the same place,
  so he glides.
- **Jump (4)** — one pose held.
- **Idle (3)** — no plain standing pose at the right size; he wags a finger.
- **Divine Diagnosis (special 1)** — the pillar-of-light drawing is a scene
  with a tiny Pope and cannot be used.
- **Punch wind-ups** reuse the hand-on-chin pose.

### Special 3 — built from existing poses (2026-12-08)

Until 2026-12-08 every fighter's 3rd special showed the coloured placeholder
box (the renderer's fallback when a frame has no picture). Each one now uses
drawings already in that friend's original art (frames: wind-up, hit,
recover). "Borrowed" = the same drawing is also used by another move.

| Character | Move | Frames used now | How good |
| --- | --- | --- | --- |
| All-In Bay | River Bluff | crouch, dive, slide kick, landing | good, all fit the move |
| Baller Bin | Market Crash | grips barrel, crouched in an oil splash, stance | good; no drawing of the barrel being slammed |
| Dotard Yao | Rage Quit | raises tablet, crouched under a pixel dome, kneel | good |
| Radio Yap | Full Body Scan | holds X-ray, thrusts X-ray (borrowed), holds X-ray | OK; looks like his other X-ray moves, no radiation ring |
| Gastro Sian | Probe Launch | holds scope, long scope lunge, landing crouch | good |
| Lawyer VD | Objection! | points, points with the scales blast, points | good |
| Lossy | Moon Shot | kneel, leap with fist up (borrowed from jump), kneel | OK; no flame at the fist |
| Lewd | Hotfix | finger-up "aha", crouched under a code dome, glasses (borrowed) | OK; a dome, not a jab |
| Pope Benedict Max | Miracle Cure | finger up (borrowed), glowing open book, finger up (borrowed) | OK; no prayer clasp or palm strike |
| Dentist Ivan | Anaesthesia | drill wind-up, drill jab (both borrowed), ready | weakest; same drawings as his other moves, no mist cloud |

Original themes, for anyone asking ChatGPT for proper poses later:
Market Crash = slams barrel down, oil shockwave; Rage Quit = smashes a
keyboard, lightning both sides; Full Body Scan = raises an X-ray panel,
radiation ring; Probe Launch = leaping lunge leading with the scope;
Objection! = points skyward, "!" flash; Moon Shot = rocket uppercut, flame at
the fist; Hotfix = rapid keyboard jab, code glyphs; Miracle Cure = prayer
clasp then radiant palm strike; Anaesthesia = numbing mist cloud ahead;
River Bluff = ducks low, hops back, springs forward low.

### Not needed yet

Get-up poses exist in most originals (Bin, Yao, Radio Yap, Gastro Sian, Lewd,
Ivan, All-In Bay, Lawyer, Pope) and victory poses in most of them, but the game
has no get-up or victory animation yet. No new art is needed for those until
the engine plays them.

## How to ask ChatGPT for a missing pose

Attach one frame of the character from `art/review/<char>-before-after.png`
(the AFTER idle) as the size and style reference, plus this text:

```
Create ONE sprite frame for a 2D fighting game, as a PNG with a fully
transparent background.

Reference image attached: this exact character, art style, and SIZE. Your
output must show the SAME character at the SAME scale — same head size, same
head-to-body ratio. Do not zoom out, do not shrink the character to fit
effects in.

Pose for this frame: [POSE DESCRIPTION]

Rules:
- Exactly one full-body character, facing RIGHT.
- Any effect (energy, motion streak, object) must be small, attached to the
  character, and fully inside the image with clear margin from every edge.
- No floor, no shadow, no scenery, no text, no frame, no border, no grid.
- Match the reference's chibi proportions, clean outlines and shading exactly.
```

For a walk or run cycle ask for all the frames of the cycle in ONE image, in a
row, and say "alternate the leading leg: left foot forward, passing, right
foot forward, passing". Drop the results in `art/incoming/<character-id>/`; a
session adds them to that character's pose map and re-runs the packer. Do not
resize or pack them yourself.

## How the rebuild works (for whoever touches sprites next)

- `python scripts/rebuild_sprites.py poses <char>` — numbered map of the original art.
- `python scripts/rebuild_sprites.py all <char>` — builds the sheet, writes the
  `spriteRect` values into the character file (nothing else in it changes) and
  writes the before/after picture.
- `python scripts/measure_sprites.py <char>` — the size/feet check; exits with
  an error if any frame fails.
- Each character has one hand-written file, `scripts/sprite_manifests/<char>.json`:
  which box of the original is which pose, and which pose each frame uses. The
  script's header explains every field. Needs Python with Pillow, numpy, scipy.
- Sheets no longer use the old fixed grid of 96x148 cells in 21 rows. Cells
  are still 148 tall with the floor on row 139, but a pose with a wide effect
  gets a wider cell (centred on the body), and identical poses are stored once.
- Old sheets and old coordinates are kept in `art/<char>/*-before-rebuild.*`.
- Each frame has a class the check judges it by: `upright` (within 12% of idle
  height), `lean` (a forward-leaning run or crouched fighting stance, 75-112%),
  `low` (crouch, lunge, lying — feet line only), `air` (airborne art).

Lessons:

1. **Check the original for rows drawn at different sizes before choosing the
   idle.** The Pope's and Lewd's top rows (the "standing" poses) are drawn
   about 10% bigger than every other row and were left unused; their idles
   come from a lower row that matches the walk and attack rows. Comparing the
   width of the face across rows shows this quickly.
2. **Flood-fill leaves black in enclosed gaps** (between an arm and the body,
   inside a halo, behind a head). These cannot be removed by rule without
   eating eyes, so each one is named in the manifest (`holes`).
3. Glowing effects drawn with a dark smudge around them leave a dirty rim; the
   manifest's `trim` option peels it (used once, Pope's glowing book).
4. Dust, impact flashes or a neighbouring drawing's effect inside a pose's box
   are removed with `erase`. Never erase across a limb — pick another pose.
5. A drawing that is really a scene (two figures, an enemy silhouette, floating
   icons) can still be used if the full-size character can be cropped out of
   it cleanly (Yao's Last Hit); otherwise leave it.
6. When the original has both a fall-backwards pose and a face-down lying pose,
   flip the lying pose so the head stays on the same side.
