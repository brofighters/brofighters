# BALANCING.md - Gameplay Tuning

This file is the quick reference for balancing Bro Fighters characters.

There are two kinds of balance values:

- Global game-feel values live in `src/sim/constants.ts`.
- Per-character values live in each character file, for example `src/sim/characters/brawler.json`.

Prefer changing per-character values when one fighter should feel different. Change global constants only when the whole game should feel different.

## Global Values

Edit `src/sim/constants.ts` for values shared by everyone:

| Value | What it controls |
| --- | --- |
| `GRAVITY` | How quickly all fighters fall. |
| `DEFAULT_WALK_SPEED_X` | Fallback left/right walk speed. |
| `DEFAULT_WALK_SPEED_DEPTH` | Fallback up/down field speed. |
| `DEFAULT_RUN_SPEED_X` | Fallback double-tap run speed. |
| `DEFAULT_JUMP_VELOCITY` | Fallback regular jump height. |
| `REGULAR_JUMP_FORWARD_SPEED_X` | Fallback forward movement during a normal jump. |
| `REGULAR_JUMP_FORWARD_SPEED_DEPTH` | Fallback depth movement during a normal jump. |
| `DOUBLE_JUMP_DASH_SPEED_X` | Fallback forward movement during dash-jump. |
| `DOUBLE_JUMP_DASH_SPEED_DEPTH` | Fallback depth movement during dash-jump. |
| `DOUBLE_JUMP_DASH_HEIGHT` | Fallback dash-jump height. |
| `DOUBLE_JUMP_DASH_GRAVITY` | Fallback dash-jump gravity. Lower values make the dash flatter and longer. |
| `DOUBLE_JUMP_DASH_DISTANCE_MULTIPLIER` | Fallback dash-jump x distance compared with a regular forward jump. |
| `DOUBLE_JUMP_WINDOW_TICKS` | Time after landing from a normal jump where jump becomes dash-jump. |
| `DOUBLE_JUMP_RECOVERY_TICKS` | Recovery lockout after landing from dash-jump. |
| `RUN_DOUBLE_TAP_TICKS` | How fast a second left/right tap must be to start running. |
| `MAX_HEALTH` | Fallback full HP. |
| `HITSTOP_TICKS` | Brief freeze when a hit connects. |
| `KNOCKDOWN_GET_UP_TICKS` | How long a knocked-down fighter lies on the floor. Counted from when the body lands, not from the hit. |
| `GET_UP_INVULN_TICKS` | Invulnerability after getting up (30 = 0.5 s) so a downed fighter can't be hit the instant they stand. |
| `GROUND_FRICTION` | Per-tick x-speed multiplier for bodies on the floor in hitstun, knockdown, KO'd, or after the round ends. Lower = shorter slide. 0.75 means a body landing at 12 px/tick slides ~36 px. |
| `HEAVY_HIT_KNOCKDOWN_DAMAGE` | Single-hit damage must be greater than this to force knockdown. |

The sim runs at 60 ticks per second, so `6` ticks is `0.1` seconds and `12` ticks is `0.2` seconds.

## Pace and commitment (TASKS.md Task 5, 2026-12-07)

First-pass numbers from Galvin's combat-feel rules: slower, readable moves
that you are stuck in if they miss. Every character JSON carries the same
movement values (set by `scripts/retime-task5.mjs`); the matching fallbacks
are in `src/sim/constants.ts`.

| Value | Before | Now | Feels like |
| --- | --- | --- | --- |
| Walk (`walkSpeedX`) | 4.2 | 3.0 | Crossing the 960 px screen: 3.8 s -> 5.3 s |
| Depth walk (`walkSpeedDepth`) | 2.6 | 2.0 | |
| Run (`runSpeedX`) | 6.2 | 5.0 | Crossing the screen: 2.6 s -> 3.2 s |
| Forward-jump speed (`regularJumpForwardSpeedX`) | 5.5 | 4.0 | |
| `GRAVITY` | 0.9 | 0.6 | Floatier |
| Jump velocity (`jumpVelocity`) | 14 | 11.5 | Same height (~110 px); air time 0.52 s -> 0.63 s |
| Dash-jump distance multiplier | 1.5 | 1.72 | Keeps the dash at ~141 px now the normal jump is shorter. Dash speed 6.875 unchanged. |
| `DOUBLE_JUMP_RECOVERY_TICKS` (dash-jump landing) | 6 | 18 | 0.1 s -> 0.3 s stuck after landing |
| Walk frames | 6 ticks | 8 ticks | Feet keep pace with the slower walk |
| Run frames | 4 ticks | 5 ticks | |

Attack timing, same for all 11 characters ("startup" = ticks before the hit
frame, "recovery" = ticks after the last hit frame):

| Move | Startup before -> now | Recovery before -> now |
| --- | --- | --- |
| punch1 | 3 -> 5 (50 -> 83 ms) | 6 -> 8 (100 -> 133 ms) |
| punch2 | 3 -> 5 (50 -> 83 ms) | 7 -> 9 (117 -> 150 ms) |
| punch3 | 6 -> 9 (100 -> 150 ms) | 17 -> 22 (283 -> 367 ms) |
| Every attacking special | 4-8 -> at least 14 (233 ms) | 0-28 -> at least 30 (500 ms) |

Rules for specials (check these when adding or retuning one):

- **At least 14 ticks of wind-up before the first hit frame, at least 30
  ticks of recovery after the last.**
- If the move launches itself (an `impulse`) before it hits, the wind-up is a
  separate frame put in FRONT of the launch frame (ids ending `_w`). Never
  stretch the launch frame: that changes the arc and the move misses.
- Extra recovery on a move that is still moving is a separate frame (ids
  ending `_r`) whose `impulse.x` cancels the leftover forward speed, so the
  fighter stands still for it instead of sliding further than before.
- Utility moves with no hit (Yao's Flash, All-In Bay's River Bluff) keep
  their instant start; they need 30 ticks after their last launch frame.
  Flash already had 32; River Bluff got a 20-tick `c1_r`.

Measured in the sim: a punch started any time in the first 26 ticks (~430 ms)
of a whiffed special's recovery lands. Dentist Ivan's Root Canal: 13 ticks,
because it slides away fast. The 3-punch combo still connects on a standing
opponent when mashed or pressed 6 ticks (100 ms) after each hit.

## Guard break (TASKS.md Task 5, 2026-12-07)

Global knobs in `src/sim/constants.ts`:

| Value | Now | What it controls |
| --- | --- | --- |
| `GUARD_MAX` | 40 | Size of each fighter's guard meter. Full at round start. |
| `GUARD_REGEN_INTERVAL_TICKS` | 3 | Ticks per 1 guard point of refill while NOT blocking (20 per second, empty to full in 2 s). Holding block stops the refill. |
| `GUARD_BREAK_STUN_TICKS` | 45 | Minimum stun (0.75 s) after a guard break. |

On screen: a thin amber bar under each fighter's blue MP bar (Galvin asked
for it 2026-12-07). It shrinks as blocked hits land and refills after block
is released.

A blocked hit drains guard by the hit's FULL damage (the defender still only
loses 20% as chip damage). The hit that takes guard to 0 or below is taken
unblocked — full damage, full effect — the defender is stunned for at least
45 ticks, and guard refills to 40. If that hit knocks down, the knockdown is
the punishment instead of the stun. A blocked 3-punch combo is 25 (guard left
15), so it never breaks guard alone; combo plus a special of 15+ damage does.

## MP (energy for specials)

Decided by Galvin 2026-12-07; first-pass numbers (TASKS.md Task 4). Global
knobs in `src/sim/constants.ts`:

| Value | Now | What it controls |
| --- | --- | --- |
| `MP_MAX` | 100 | Size of the MP bar. |
| `MP_ROUND_START` | 100 | MP every fighter has when a round starts. |
| `MP_REGEN_INTERVAL_TICKS` | 12 | Ticks per 1 MP of passive refill. 12 = about 5 MP per second, so an empty bar takes 20 s to fill. Lower = faster. |
| `MP_GAIN_PUNCH_HIT` | 3 | MP the attacker gets when a normal punch (punch1/2/3) lands unblocked. Earned once per swing, even if the punch hits several fighters. Blocked punches, specials and dash attacks give none. |

Per-move cost: each special's `mpCost` in the character JSON (table in
SPECIALS.md). Raise a move's cost to make it rarer; lower it to make it a
spammable tool. Refill does not run while a fighter is KO'd or after the round
ends.

**Refill keeps running while a special is playing** (Galvin's call,
2026-12-07). So at human speed three specials in a row leave about 20-30 MP
and a cheap 4th can still come out. Don't pause refill during specials unless
Galvin changes this.

## Per-Character Values

Edit a character JSON file such as `src/sim/characters/brawler.json` for fighter-specific balance:

| Field | What it controls |
| --- | --- |
| `maxHealth` | Full HP. If omitted, uses `MAX_HEALTH`. |
| `body.w` | Body width / default hurtbox width. |
| `body.d` | Body depth / how easy the fighter is to hit in the field. |
| `body.h` | Body height / default hurtbox height. |
| `walkSpeedX` | Left/right walk speed. |
| `walkSpeedDepth` | Up/down field movement speed. |
| `runSpeedX` | Double-tap run speed. |
| `jumpVelocity` | Regular jump height. |
| `regularJumpForwardSpeedX` | Forward movement during a normal forward jump. |
| `regularJumpForwardSpeedDepth` | Depth movement during a normal diagonal jump. |
| `doubleJumpDashSpeedX` | Forward dash-jump distance/speed. |
| `doubleJumpDashSpeedDepth` | Depth movement during dash-jump. |
| `doubleJumpDashHeight` | Dash-jump vertical height. |
| `doubleJumpDashGravity` | Dash-jump gravity. Lower values increase airborne time and total distance. |
| `doubleJumpDashDistanceMultiplier` | Horizontal dash-jump distance compared with a regular forward jump. |

## Attack Values

Attack tuning lives on each active `hitbox` inside `frames`.

| Hitbox Field | What it controls |
| --- | --- |
| `x` | How far in front of the fighter the hitbox appears. Bigger means more reach. |
| `z` | Where the hitbox sits in depth. Usually `0`. |
| `h` | Height of the hitbox center. |
| `w` | Melee range / half-width in front-back space. |
| `d` | Depth range / how forgiving the move is up/down the field. |
| `hh` | Vertical range / how well it hits jumping or crouched targets. |
| `damage` | HP removed on hit. |
| `hitstun` | How long the victim cannot act. |
| `knockbackX` | Horizontal pushback. |
| `knockbackH` | Upward launch. |
| `knockdown` | Whether the hit knocks the victim down. |

**Crowd hits (task S1, 2026-12-08):** a hitbox hits every fighter it overlaps,
each once per swing, in versus and story mode. Each victim's block and guard are
judged on their own. So a wide `w` or `d` now makes a move hit more people, not
just hit more easily: tune crowd-clearing moves with that in mind.

Any unblocked single hit with `damage` greater than `HEAVY_HIT_KNOCKDOWN_DAMAGE`
also knocks the victim down, even if `knockdown` is not set on the hitbox.

Frame timing also affects balance:

| Frame Field | What it controls |
| --- | --- |
| `durationTicks` | Startup, active, and recovery timing depending on which frame it is. |
| `cancelInto` | Combo timing window for chaining attacks. |
| `impulse` | Movement added when that frame starts, useful for lunges or rising attacks. |

## Story mode (Level 1-1, tuned in TASKS.md task S6, 2026-12-09)

Full spec and history: LEVEL-1-1.md. Enemy numbers live in
`src/sim/characters/ri-*.json`; the waves in `src/sim/stages/level-1-1.json`.

| | Student | Prefect | Teacher |
| --- | --- | --- | --- |
| Health | 80 | 160 | 400 (+50% per extra player) |
| Punch damage | 6, 7 | 6, 7, 12 | 14 heavy; Detention Slip 18 (40 MP) |
| Wind-up | 10 ticks | 7 ticks | 16 ticks (slip 20) |
| Decides every | 22 ticks | 18 ticks | 20 ticks |
| Attack chance per decision | 75% | 65% | 70% |
| Backs off after a string | 24 ticks | 20 ticks | 0 |

Targets S6 aimed at, and where the bot report landed:

| Target | Bot result |
| --- | --- |
| Solo clear 2-4 min | bot 98-110 s; a human aims worse, about 2-3 min |
| Careful solo player ends with 30-60% health | bot ends with ~60% |
| Idle player fails wave 1 in ~40 s | 41-49 s |
| Two players not swamped in wave 1 | wave 1 costs each ~5% |

Re-run the numbers: `npx vitest run test/ai.test.ts -t "bot clears|idle player"`
prints the bot report. Student `thinkTicks` can go lower now that blocks no
longer merge (fixed in `ai.ts`, 2026-12-09).

## Other Useful Balance Knobs

These are not all separate fields yet, but they are worth tracking as characters grow:

- Attack startup: frames before a hitbox appears.
- Active frames: how long a hitbox stays dangerous.
- Recovery: frames after the hitbox disappears before the fighter can act.
- Hurtbox shape: whether a move exposes or protects the fighter.
- Block safety: damage reduction and pushback while blocking.
- Combo routes: which moves can cancel into which follow-ups.
- Special input window: how forgiving a special move sequence is.
- Knockdown/get-up behavior: how long the player loses control.
- Arena movement: whether the character controls depth quickly or slowly.

## Current Baseline

Template Guy is the baseline fighter. When adding a new bro, copy Template Guy's values first, then adjust one or two knobs at a time:

- More HP but slower movement = tank.
- Faster walk/run but lower damage = agile.
- Longer hitboxes but slower startup/recovery = ranged melee.
- Higher damage but shorter range = risky brawler.
- Strong dash-jump but longer recovery = burst movement.

## Counter & heal (added 2026-12-07)

Two new per-state mechanics; values are first-pass and awaiting playtest:

- **Counter (`counter` on a StateDef):** Objection! — 14-tick window, absorbs
  the incoming hit fully, 20-damage punish (26 hitstun). Keep the window
  shorter than the state's total duration so a whiffed counter still leaves a
  punishable tail — the read has to be worth the commitment. Under the
  slower-pace specials (~50-tick stance) a whiffed Objection! now leaves a
  ~36-tick punishable tail.
- **Heal (`heal` on a StateDef):** Hotfix +50, Miracle Cure +75, both firing at
  frame 1 of 3. A heal is a commitment (control locked for the full ~50-tick
  animation, no damage); size it against the 500-HP pool and the punish window
  it opens.
