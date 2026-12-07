# ARENAS.md — arena backdrop rules

## Art style (decided by Galvin 2026-12-07)

Every arena must match the style of the first two (Raffles Institution, Raffles
Junior College): a **stylized, painted 2D game background** — not a photo.

- Bright, saturated colours; clear blue sky with big fluffy white clouds where
  the sky shows.
- Clean, crisp detail, like a 16-bit / modern pixel-art fighting-game stage.
- **Straight-on, eye-level side view** (camera faces the scene head-on, like a
  stage backdrop). No top-down, no strong perspective, no fisheye.
- **No people, no text, no UI icons** in the image.
- **Walkable ground fills the bottom third:** the line where the back wall /
  buildings meet the ground sits about **65-70% of the way down**. Fighters
  stand between 67% and 90% down the screen, so that band must be open floor
  (grass, tiles, paving) with nothing tall standing in it.
- **Wide shape:** about 2.2 : 1 (the game stretches it across a field roughly
  2.7 screens wide, so wider is better). Ask for 21:9.

Current arenas: Raffles Institution, Raffles Junior College, Atrium, Classrooms.
Atrium: stylized art in (Galvin's Nano Banana image, 1584x672, used at native
size; source kept in `art/arenas/atrium/atrium-stylized-original.webp`).
Classrooms: still an upscaled photo (stopgap) until the stylized art arrives.

When an arena image is replaced at the same path, bump `ASSET_VERSION` in
`src/main.ts` so browsers fetch the new picture instead of a cached one.

## How to swap in new art

Save the image as `atrium.png` / `classrooms.png` anywhere and tell Claude the
path. Claude replaces `public/assets/arenas/<name>.png` (resizing to the same
shape as the others), checks it in-game, and deploys on Galvin's yes.

## Nano Banana prompts

Attach two images with each prompt: (1) the reference photo of the place,
(2) `public/assets/arenas/raffles-institution.png` as the style reference.
Set aspect ratio to **21:9**.

### Atrium

> Redraw the place in image 1 as a 2D fighting-game stage background in exactly
> the art style of image 2: stylized painted pixel-art look, bright saturated
> colours, crisp clean detail. Change the camera to a straight-on, eye-level side
> view, as if standing on the atrium floor looking at the back wall. Back wall:
> the large heraldic coat-of-arms banner centred, a white upper gallery with a
> row of framed portraits running left to right, dark green columns, glimpses of
> green garden through openings at the sides. Ground: the polished compass-rose
> floor of brown, cream and checkered tiles, seen from the side, filling the
> bottom third of the image, completely open and empty. The line where the back
> wall meets the floor sits about two-thirds of the way down. Remove the display
> boards and stands from the floor. Warm indoor daylight. No people, no text, no
> logos other than the coat of arms. Wide 21:9 composition.

### Classrooms

> Redraw the place in image 1 as a 2D fighting-game stage background in exactly
> the art style of image 2: stylized painted pixel-art look, bright saturated
> colours, crisp clean detail, clear blue sky with big fluffy white clouds.
> Change the camera to a straight-on, eye-level side view. Background: modern
> three-storey school classroom blocks with white railings and corridors, a
> covered steel-and-louvre bridge linking two blocks across the middle, a curved
> glass canopy, a round beige tower behind, tropical plants and palms along the
> base. Ground: a wide open paved courtyard with a red-brick path, filling the
> bottom third of the image, completely open and empty. The line where the
> buildings meet the ground sits about two-thirds of the way down. No people,
> no text, no logos. Wide 21:9 composition.

If the first result keeps the photo's angle, follow up with: "Make it a flat,
straight-on side view like image 2, horizon two-thirds down, open floor in
front."
