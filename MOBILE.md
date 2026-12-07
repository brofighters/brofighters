# MOBILE.md — Phone mode (design only, NOT approved to build)

Status: **design notes only.** CLAUDE.md and ONLINE.md still say the game is
PC-only with no touch controls. Do not write touch-control code until Galvin
lifts that rule in writing.

## Why phone mode means online play
Couch mode is several players on one shared screen, and one phone cannot be
several players. Phone mode only makes sense as "each friend joins an online
room from their own phone."

## How it plugs in (architecture)
The touch pad is one more input source in `src/input/`, next to keyboard and
gamepad. It produces the same `InputState` (left/right/up/down, punch=Attack,
jump, block=Guard). The sim (`src/sim/`) never changes for phone mode.

## Decisions

| Item | Decision | Date |
|---|---|---|
| Start button | Pause / confirm | 2026-12-07 (Galvin) |
| Select button | Back / return to character select | 2026-12-07 (Galvin) |
| Buttons | D-pad (up/down/left/right), Attack, Jump, Guard, Start, Select. No kick button (LF2 three-button rule). | 2026-12-07 |
| Orientation | **Landscape, full screen.** Buttons overlaid see-through in the bottom corners (D-pad bottom-left, Attack/Jump/Guard bottom-right, Start/Select small at the top). Portrait rejected: the 16:9 arena would fill only about a quarter of the screen. Holding the phone upright shows a "rotate your phone" screen. | 2026-12-07 (Galvin) |

## Known problems to handle when building
1. Small screen with up to 8 fighters; thumbs cover the corners.
2. Specials (`guard + forward + attack`) are harder on glass: big buttons,
   test on a real phone.
3. Browser behaviour: block double-tap zoom, scrolling, pull-to-refresh and
   long-press text selection. iPhone Safari has no true fullscreen.
4. More lag on mobile data.
5. Show a "rotate your phone" screen in the wrong orientation.
