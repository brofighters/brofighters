# RI-ENEMY-ART.md — image prompts for the Story Mode baddies

_Written 2026-12-09 (TASKS.md task S8). **Done:** Galvin generated all 5
sheets the same day; `scripts/pack_ri_sprites.py` cuts them into the game
(LEVEL-1-1.md "Enemy sprites as built"). To redo one sheet, regenerate it with
the same prompt and grid, save it over the old file, run
`python scripts/pack_ri_sprites.py --review`, then
`python scripts/measure_sprites.py ri-student ri-prefect ri-teacher`._

## What to make: 5 sheets

| # | Sheet | Grid | Aspect ratio | Save it as |
| --- | --- | --- | --- | --- |
| 1 | Boy student | 6 x 4 | 3:2 landscape (1536x1024) | `art/ri-student/ri-student-sprites-source.png` |
| 2 | Girl student | 6 x 4 | 3:2 landscape (1536x1024) | `art/ri-student/ri-student-girl-sprites-source.png` |
| 3 | Boy prefect | 6 x 6 | 1:1 square (1024x1024 or larger) | `art/ri-prefect/ri-prefect-sprites-source.png` |
| 4 | Girl prefect | 6 x 6 | 1:1 square (1024x1024 or larger) | `art/ri-prefect/ri-prefect-girl-sprites-source.png` |
| 5 | Teacher (mini-boss) | 6 x 5 | 1:1 square (1024x1024 or larger) | `art/ri-teacher/ri-teacher-sprites-source.png` |

The aspect ratio fits the grid so each pose gets a roughly square slot (the
Lossy reference is 6 x 4 at 1536x1024). Pick the biggest size the tool offers:
more pixels per pose means cleaner sprites after cutting.

Prefects get their own sheets, not an edit of the student sheets, because they
also need a run and a 3-hit uppercut combo that students don't have.

## Steps (for Galvin)

1. Open Nano Banana (Gemini) or ChatGPT and start a **new chat for each sheet**.
2. Attach **one style reference**: `art/lossy/lossy-sprites-source.png` (it's
   in this project folder). It shows the art style the game uses.
   **Do not attach the RI photo**: it shows real students' faces, and the
   generator may copy them. The uniform is described in the prompt instead.
3. Paste the **style block** below, then the prompt for that sheet, as one message.
4. Check the result against the checklist at the bottom. If one thing is wrong,
   reply with a short fix ("same sheet, but the walk row must alternate legs").
   If the whole sheet is off, regenerate.
5. Download the image (PNG) and save it with the exact name and folder from the
   table. Create the folder if it doesn't exist.
6. When all 5 are saved (or just the ones you have), tell Claude Code
   "the RI art is in" and it will cut them into the game.

If the generator can't fit a whole sheet, ask for it one row at a time in the
same chat ("now only row 2, same character, same size") and save the rows as
`...-sprites-source-row1.png`, `-row2.png`, and so on.

## Style block (paste first, every time)

```
Match the art style of the attached sprite sheet exactly: chibi pixel-art
fighting-game sprites, big head (about 1/3 of the body height), dark outlines,
warm soft shading, the same level of detail and the same character size.

Sheet rules:
- Pure black background (#000000). No grid lines, no labels, no text, no
  borders, no shadows on the floor.
- One character only, the SAME person in every pose: same face, same hair,
  same clothes, same colours.
- Every pose faces RIGHT.
- Every pose is drawn at the SAME scale. Never draw a pose smaller to make it
  fit. Leave clear black space between poses so they don't touch.
- Standing poses all have their feet on the same line within their row.
- Whole body visible in every pose, including feet and hair.
- Arrange the poses in the exact rows and order listed below, left to right.
```

## Prompt 1 — boy student

```
Character: a teenage boy, a student at a Singapore secondary school, about 15,
short neat black hair, a cocky, annoyed expression (he is a street-brawler
baddie, not a hero).
Uniform: short-sleeved white collared shirt tucked in, a small dark-green
school crest on the left chest, plain white trousers, black belt with a silver
buckle, white sneakers.

Make a sprite sheet with 4 rows, 6 poses per row:
Row 1: fighting stance (fists up), fighting stance breathing in (slightly
  lower), fighting stance breathing out, blocking (both forearms crossed in
  front of his face), hit flinch (head snapped back, eyes shut), hit flinch
  stronger (leaning further back, arms flung out).
Row 2: walk cycle of 6 frames: right leg forward, legs passing, LEFT leg
  forward, legs passing, right leg forward, legs passing. The front leg MUST
  alternate between right and left. Arms swing loosely, fists half closed.
Row 3: punch combo: left-hand jab wind-up (fist pulled back), left jab fully
  extended forward, jab recovering; right-hand cross wind-up (shoulders
  turned), right cross fully extended forward, cross recovering.
Row 4: knocked down: hit hard and toppling backwards, falling backwards in the
  air, body horizontal in mid-air, landing on his back, lying flat on his back
  dazed, (leave the 6th spot empty).
```

## Prompt 2 — girl student

```
Character: a teenage girl, a student at a Singapore secondary school, about 15,
black hair tied back in a ponytail with a short fringe, a fierce, annoyed
expression (she is a street-brawler baddie, not a hero).
Uniform: short-sleeved white collared blouse tucked in, a small dark-green
school crest on the left chest, a dark-green pleated skirt down to the knees,
white ankle socks, black school shoes.

Make a sprite sheet with 4 rows, 6 poses per row:
Row 1: fighting stance (fists up), fighting stance breathing in (slightly
  lower), fighting stance breathing out, blocking (both forearms crossed in
  front of her face), hit flinch (head snapped back, eyes shut), hit flinch
  stronger (leaning further back, arms flung out).
Row 2: walk cycle of 6 frames: right leg forward, legs passing, LEFT leg
  forward, legs passing, right leg forward, legs passing. The front leg MUST
  alternate between right and left. Arms swing loosely, fists half closed.
Row 3: punch combo: left-hand jab wind-up (fist pulled back), left jab fully
  extended forward, jab recovering; right-hand cross wind-up (shoulders
  turned), right cross fully extended forward, cross recovering.
Row 4: knocked down: hit hard and toppling backwards, falling backwards in the
  air, body horizontal in mid-air, landing on her back, lying flat on her back
  dazed, (leave the 6th spot empty). Keep the skirt modest in every pose: it
  stays down over her knees.
```

## Prompt 3 — boy prefect

```
Character: a teenage boy school prefect, about 17, a little taller and
stockier than a regular student, short black hair neatly combed, stern
"you're in trouble" scowl.
Uniform: short-sleeved white collared shirt tucked in, a dark-green necktie
with thin white stripes, a gold prefect badge pinned on the right chest, a
small dark-green school crest on the left chest, plain white trousers, black
belt with a silver buckle, white sneakers.

Make a tall sprite sheet with 6 rows, 6 poses per row:
Row 1: fighting stance (fists up), fighting stance breathing in, fighting
  stance breathing out, blocking (both forearms crossed in front of his face),
  hit flinch, hit flinch stronger (leaning further back, arms flung out).
Row 2: walk cycle of 6 frames, the front leg MUST alternate: right leg
  forward, passing, LEFT leg forward, passing, right forward, passing.
Row 3: run cycle of 6 frames, leaning forward, arms pumping, the front leg
  MUST alternate: right leg forward, passing, LEFT leg forward, passing, right
  forward, passing. One frame with both feet off the ground.
Row 4: punch combo: left jab wind-up, left jab fully extended, jab recovering;
  right cross wind-up, right cross fully extended, cross recovering.
Row 5: uppercut finisher: crouching low with a fist cocked by his hip, crouching
  lower, rising with the fist swinging up, uppercut with the arm fully raised
  above his head, follow-through on his toes, back to his fighting stance.
Row 6: knocked down: toppling backwards, falling backwards in the air, body
  horizontal in mid-air, landing on his back, lying flat on his back dazed,
  (leave the 6th spot empty).
```

## Prompt 4 — girl prefect

```
Character: a teenage girl school prefect, about 17, black hair in a neat
ponytail with a short fringe, stern "you're in trouble" scowl.
Uniform: short-sleeved white collared blouse tucked in, a dark-green necktie
with thin white stripes, a gold prefect badge pinned on the right chest, a
small dark-green school crest on the left chest, a dark-green pleated skirt
down to the knees, white ankle socks, black school shoes.

Make a tall sprite sheet with 6 rows, 6 poses per row:
Row 1: fighting stance (fists up), fighting stance breathing in, fighting
  stance breathing out, blocking (both forearms crossed in front of her face),
  hit flinch, hit flinch stronger (leaning further back, arms flung out).
Row 2: walk cycle of 6 frames, the front leg MUST alternate: right leg
  forward, passing, LEFT leg forward, passing, right forward, passing.
Row 3: run cycle of 6 frames, leaning forward, arms pumping, the front leg
  MUST alternate: right leg forward, passing, LEFT leg forward, passing, right
  forward, passing. One frame with both feet off the ground.
Row 4: punch combo: left jab wind-up, left jab fully extended, jab recovering;
  right cross wind-up, right cross fully extended, cross recovering.
Row 5: uppercut finisher: crouching low with a fist cocked by her hip,
  crouching lower, rising with the fist swinging up, uppercut with the arm
  fully raised above her head, follow-through on her toes, back to her
  fighting stance.
Row 6: knocked down: toppling backwards, falling backwards in the air, body
  horizontal in mid-air, landing on her back, lying flat on her back dazed,
  (leave the 6th spot empty).
Keep the skirt modest in every pose: it stays down over her knees.
```

## Prompt 5 — teacher (mini-boss)

The teacher is written as a man; change "man" to "woman" (and "his" to "her")
if you'd rather have a female teacher. The game doesn't care either way.

```
Character: a strict school teacher, a man in his 40s, short black hair going
grey at the sides, rectangular glasses, a deep frown. Heavier build than the
students, adult proportions but still in the same chibi style.
Clothes: light-blue long-sleeved office shirt with the sleeves rolled to the
elbows, tucked into dark-grey trousers, brown belt, black leather shoes, a
dark-green lanyard with a staff ID card around his neck. He always holds a
thick brown cardboard file folder in his left hand.

Make a tall sprite sheet with 5 rows, 6 poses per row:
Row 1: standing ready (file held at his side, free fist raised), ready breathing
  in, ready breathing out, blocking (holding the file up in front of his face
  like a shield), hit flinch (glasses askew), hit flinch stronger (leaning far
  back).
Row 2: walk cycle of 6 frames, slow and heavy, the front leg MUST alternate:
  right leg forward, passing, LEFT leg forward, passing, right forward, passing.
Row 3: heavy attack, swatting with the file: raising the file high behind his
  head (big wind-up), swinging it down hard in front of him, the file at the
  bottom of the swing with a small impact spark, pulling back to his ready
  stance. (leave the last 2 spots empty)
Row 4: "Detention Slip" throw: pulling a pink detention slip out of the file,
  flicking the slip forward hard with his free hand (the slip flying out in
  front of him with white speed lines), arm still extended after the throw.
  (leave the last 3 spots empty)
Row 5: knocked down: toppling backwards, falling backwards in the air (file
  flying out of his hand), body horizontal in mid-air, landing on his back,
  lying flat on his back dazed with glasses crooked, (leave the 6th spot
  empty).
```

## Checklist before saving

- [ ] Black background, no grid, no labels or text.
- [ ] Same face, hair and clothes in every pose.
- [ ] All poses face right and are the same size (a crouch is lower, not smaller).
- [ ] The walk (and run) rows really alternate left and right leg.
- [ ] Whole body visible in every pose; poses don't touch each other.
- [ ] Girls: green pleated skirt at the knee in every pose.
- [ ] Prefects: green striped tie and gold badge visible.

## For the session that cuts the art in

Frame ids each pose fills (from the enemy JSONs; keep ids, durations and
hitboxes, change only `spriteSheet`, `spriteVariants` and `spriteRect`):

- Student / prefect: row 1 -> `idle0-2`, `block0`, `hit0-1`; row 2 ->
  `walk0-5`; punch row -> `p1_0-2`, `p2_0-2`; knockdown row -> `kd0-4`.
- Prefect extra: run row -> `run0-7` (6 poses, loop 8 frames by reusing 2);
  uppercut row -> `p3_0-5`.
- Teacher: row 1 -> `idle0-2`, `block0`, `hit0-1`; row 2 -> `walk0-5`;
  row 3 -> `p3_0`, `p3_1`, `p3_2`, `p3_5`; row 4 -> `sp_w`, `sp_1`, `sp_r`;
  row 5 -> `kd0-4`.
- Girls go in `spriteVariants`, so boy and girl sheets must share one
  `spriteRect` layout per character: pack them to the same cells.
- One scale per character (boy and girl share it), feet on row 139,
  `python scripts/measure_sprites.py` 0 failing frames on every sheet.
