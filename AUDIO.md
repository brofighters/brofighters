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
- **Fight music (decided 2026-12-07): a playlist of about 10 minutes** — the RI
  anthem as a retro fight remix plus 4 original tracks. Songs play one after
  another and the list loops. **Each new fight starts on the next song.**
- **RI anthem tune source:** Galvin supplied a YouTube instrumental
  (youtube.com/watch?v=XWTiOGav2SE, "Raffles Institution Anthem"). No sheet music
  exists online. Claude downloaded the audio to a temporary folder (with Galvin's
  OK), pulled the notes out with Spotify's Basic Pitch transcription tool, and
  cleaned them up into quarter notes + chords (`RI_ANTHEM_*` in
  `scripts/make_music.py`). The recording itself is not stored or shipped.
  **It is an approximation: Claude cannot hear it, so Galvin checks it by ear.**
  The tune (music by David Lim, words E W Jesudason) is probably still under
  copyright; accepted as low risk for a game among friends.
- Other RI songs (Founder's Day song, sports cheers, songbook songs) can still be
  added later from sheet music, MIDI or a recording link.

## Playback rules

- **Menu theme** plays on every screen except an active fight (`screen === "play"`).
  It fades out (0.4 s) when a fight starts and comes back (from its start) on
  return to the menu.
- **Browsers block sound until the first key press or click**, so music starts then.
- **Mute: F2** anywhere, or the speaker button in the top-right of menu screens.
  The choice is saved in the browser (`localStorage` key `bro-fighters:music-muted`).
- **Music volume: 0.45** (leaves room for future sound effects).
- **Fight playlist** plays during a fight (`screen === "play"`) in the order of
  `PLAYLISTS.fight` in `src/audio/tracks.ts`; each fight starts on the next song.
  Fight songs are streamed (not fully decoded up front) to save memory.
- The menu theme loops gaplessly (Web Audio): the intro plays once, then the
  track loops from `loopStart` to `loopEnd`.
- Debug: every music event is logged to the browser console with `[music]`, and
  `window.__broMusic` holds the current status (locked / playing / muted / error).
- Music lives outside the simulation (`src/audio/`) and never touches `step()`.

## Track list

| id | file | made by | length | loop |
|---|---|---|---|---|
| `menu` | `public/assets/music/menu-theme.ogg` | `scripts/make_music.py` (original) | 51.2 s | 12.8 s → 51.2 s |
| `fight-ri-anthem` | `fight-ri-anthem.ogg` | RI Institution Anthem, retro remix, E major 132 BPM | ~2:30 | playlist |
| `fight-recess-rumble` | `fight-recess-rumble.ogg` | original, A minor 160 BPM | ~1:30 | playlist |
| `fight-canteen-chaos` | `fight-canteen-chaos.ogg` | original, D major 140 BPM, bouncy | ~1:45 | playlist |
| `fight-detention-showdown` | `fight-detention-showdown.ogg` | original, C minor 120 BPM, heavy half-time | ~1:45 | playlist |
| `fight-sports-day-sprint` | `fight-sports-day-sprint.ogg` | original, G major 172 BPM, fast | ~1:35 | playlist |

Fight files live in `public/assets/music/`; exact lengths are printed by
`scripts/make_music.py`. Each fight song plays once through and ends cleanly.

### `menu` — "Waiting for the Fight"
E minor, 150 BPM, 32 bars. Bars 1-8 intro (bass + arpeggios, drums build) play once.
Loop: bars 9-16 main tune (Em-C-D-B), bars 17-24 higher, syncopated tune,
bars 25-28 breakdown (no drums), bars 29-32 snare-roll build back into bar 9.
