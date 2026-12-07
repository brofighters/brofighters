# AUDIO.md — music rules and track list

Decided by Galvin 2026-12-07. Read this before touching music or sound.

## Decisions

- **Style: retro arcade instrumentals, no vocals.** Tracks are written as notes in
  `scripts/make_music.py` and rendered to small `.ogg` files in
  `public/assets/music/`. No recordings of real performances.
- **Swappable.** A track is just a file plus loop points in `src/audio/tracks.ts`.
  A better file (e.g. made in Suno) can replace one without code changes beyond
  its loop points.
- **Singapore national anthem: dropped.** Using it as fight music risks breaching
  the National Symbols Act's "respectful use" rules, and the game is on a public URL.
- **RI school anthem / other RI songs (arena music): waiting on sheet music or
  MIDI from Galvin.** Claude cannot learn a tune by ear. Candidates: the
  Institution Anthem (*Auspicium Melioris Aevi*), the Founder's Day song, sports
  cheers (e.g. "V-I-C-T-O-R-Y, this is Raffles' battle cry"), songbook songs.
  Gaps get filled with original "RI sports day" style tracks.

## Playback rules

- **Menu theme** plays on every screen except an active fight (`screen === "play"`).
  It fades out (0.4 s) when a fight starts and comes back on return to the menu.
- **Browsers block sound until the first key press or click**, so music starts then.
- **Mute: F2** anywhere, or the speaker button in the top-right of menu screens.
  The choice is saved in the browser (`localStorage` key `bro-fighters:music-muted`).
- **Music volume: 0.45** (leaves room for future sound effects).
- Looping is gapless (Web Audio): the intro plays once, then the track loops
  from `loopStart` to `loopEnd`.
- Debug: every music event is logged to the browser console with `[music]`, and
  `window.__broMusic` holds the current status (locked / playing / muted / error).
- Music lives outside the simulation (`src/audio/`) and never touches `step()`.

## Track list

| id | file | made by | length | loop |
|---|---|---|---|---|
| `menu` | `public/assets/music/menu-theme.ogg` | `scripts/make_music.py` (original) | 51.2 s | 12.8 s → 51.2 s |

### `menu` — "Waiting for the Fight"
E minor, 150 BPM, 32 bars. Bars 1-8 intro (bass + arpeggios, drums build) play once.
Loop: bars 9-16 main tune (Em-C-D-B), bars 17-24 higher, syncopated tune,
bars 25-28 breakdown (no drums), bars 29-32 snare-roll build back into bar 9.
