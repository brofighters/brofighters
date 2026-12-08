# MOBILE.md — Phone mode

Status: **BUILT + deployed 2026-12-07** (Galvin lifted the PC-only rule 2026-12-07).
This is the source of truth for phone mode. If a later instruction
contradicts it, ask which wins, then update this file.

## Why phone mode means online play
Couch mode is several players on one shared screen, and one phone cannot be
several players. Phone mode is "each friend joins an online room from their
own phone." PC players and phone players can be in the same room.

## How it plugs in (architecture)
The touch pad is one more input source in `src/input/`, next to keyboard and
gamepad. It produces the same `InputState` (left/right/up/down, punch=Attack,
jump, block=Guard). The sim (`src/sim/`) never changes for phone mode, and
the network messages don't change either: a phone sends the same inputs a PC
does.

## Decisions

| Item | Decision | Date |
|---|---|---|
| Platform | Phone browsers allowed for online play, alongside PC. | 2026-12-07 (Galvin) |
| Start button | Pause / confirm. The game has no pause today and an online match can't freeze for the other players, so during an online fight Start does nothing until a pause feature exists. In menus it confirms (same as Enter). | 2026-12-07 (Galvin) |
| Select button | Back / return to character select (same as Escape in menus). | 2026-12-07 (Galvin) |
| Buttons | D-pad (up/down/left/right), Attack, Jump, Guard, Start, Select. No kick button (LF2 three-button rule). | 2026-12-07 |
| Action button order | **Attack, Jump, Guard from left to right** (Attack bottom-left of the cluster, Jump raised in the middle, Guard bottom-right). | 2026-12-07 (Galvin) |
| Orientation | **Landscape, full screen.** Buttons overlaid see-through in the bottom corners (D-pad bottom-left, Attack/Jump/Guard bottom-right, Start/Select small at the top). Portrait rejected: the 16:9 arena would fill only about a quarter of the screen. Holding the phone upright shows a "rotate your phone" screen. | 2026-12-07 (Galvin) |

## Build brief (one task, one session)

Goal: a friend opens brofighters.galvingames.workers.dev on a phone, turns it
sideways, joins a room by code, picks a fighter and fights using on-screen
buttons — with nothing else on a PC changing.

Do:
1. **Detect a touch phone** (touch-capable and no mouse/fine pointer). Only
   then show the touch layer. PCs must look and play exactly as before.
2. **Touch input source** in `src/input/touch.ts`, registered in
   `inputManager.ts` like a gamepad. Multi-touch: holding a direction and
   pressing an action at the same time must work, and sliding a thumb across
   the D-pad must change direction without lifting (diagonals allowed).
3. **Button overlay** (HTML/CSS over the canvas, not drawn by the renderer):
   layout per the Decisions table, see-through, buttons at least ~64 px, light
   up while pressed. Attack/Jump/Guard labelled with words, not letters.
4. **Menus by tap.** Every screen a phone player passes through (title,
   online create/join, character select, round end) must work with
   Start/Select and taps. Name and room-code entry must bring up the phone's
   own keyboard (a real text field), since there is no physical keyboard.
5. **Browser fixes:** block double-tap zoom, pinch zoom, page scroll,
   pull-to-refresh, long-press text selection/magnifier and the long-press
   menu on the game area. Request fullscreen on the first tap where the
   browser allows it (Android Chrome); on iPhone Safari, fit the game to the
   visible area instead.
6. **Rotate screen:** when held upright, cover the game with "Turn your phone
   sideways" and send no inputs.
7. **Debug panel** (per Galvin's Rule 2): a hidden toggle (e.g. `?debug=1`)
   that shows which touch buttons the game thinks are held, and the current
   orientation.

Don't: change anything in `src/sim/`, the network message format, or how
PC keyboard/gamepad play works.

Verify before reporting done:
- Run in the browser pane with mobile emulation (`resize_window` preset
  mobile, then a landscape size such as 844x390). Screenshot portrait
  (rotate screen) and landscape (buttons over the arena).
- Confirm by script that pressing touch buttons sets the right InputState,
  including direction + action held together and a special
  (Guard + forward + Attack).
- Confirm a PC-sized window shows no touch layer.
- Run `npm test` (includes test/determinism.test.ts); it must still pass.
- Deploy to Cloudflare as ONLINE.md describes, and tell Galvin the exact
  steps to test on his own phone, since emulation can't catch every real-
  phone quirk.

## As built (2026-12-07)

- Code: `src/input/touchPad.ts` (pure pad state + D-pad direction maths, unit
  tested in `test/touch.test.ts`), `src/input/touch.ts` (overlay, text field,
  rotate cover, browser fixes, debug panel), registered via
  `InputManager.setTouch()` as source id **200** (`TOUCH_PLAYER_ID`).
- Phone detection: touch-capable AND no fine pointer (`any-pointer: fine`).
  URL overrides for testing: `?touch=1` forces phone mode on a PC, `?touch=0`
  forces it off.
- Attack sends punch (+kick, same as the keyboard which maps both to one key),
  Guard sends block. Start = Enter, Select = Escape (synthetic key presses, so
  every menu reuses the keyboard logic).
- In menus only Select/Start show (top centre); menus are tapped directly.
  In a fight the D-pad and Attack/Jump/Guard show, and Select/Start move to
  the top corners so the health bars stay visible.
- **Local game on a phone (decision by Claude, 2026-12-07):** online fights
  are not built yet (ONLINE.md phase 2), so to let a phone actually fight
  today, "Start Game" on a phone makes the touch pad Player 1 and keyboard
  Player 2 stands in as an idle sparring partner. PCs unchanged.
- Name / room-code entry: a see-through real `<input>` sits exactly over the
  canvas box (16px font so iPhone doesn't zoom); the keyboard's Go key
  creates / joins.
- Debug: `?debug=1` shows a panel (held buttons, orientation, size, mode,
  fullscreen). Console: `__broTouch.status()`, `__broTouch.held()`,
  `__broTouch.log`; `__broGame.fighters()` (read-only fighter state).
- Browser-pane emulation note: the pane only emulates a touch phone below
  768 px wide, so landscape was tested at 740x360 (844x390 looks like a PC
  there). Fullscreen can't be confirmed in emulation; check on a real Android.

## Known problems to watch
1. Small screen with up to 8 fighters; thumbs cover the corners.
2. Specials (`guard + forward + attack`) are harder on glass — get Galvin
   to try them on a real phone.
3. iPhone Safari has no true fullscreen; its bars take some space.
4. More lag on mobile data than PC on Wi-Fi.
