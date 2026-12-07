/**
 * Music track list. Rules and the full track table live in AUDIO.md.
 * Loop points are in seconds and must match what scripts/make_music.py prints.
 */

export interface TrackDef {
  id: string;
  /** Path under public/, e.g. /assets/music/x.ogg */
  path: string;
  /** The intro (0 -> loopStart) plays once; then loopStart -> loopEnd repeats. */
  loopStart: number;
  loopEnd: number;
}

export const MUSIC_VOLUME = 0.45;
export const MUSIC_FADE_SECONDS = 0.4;
export const MUSIC_MUTED_STORAGE = "bro-fighters:music-muted";

export const TRACKS = {
  menu: {
    id: "menu",
    path: "/assets/music/menu-theme.ogg",
    loopStart: 12.8,
    loopEnd: 51.2,
  },
} satisfies Record<string, TrackDef>;

export type TrackId = keyof typeof TRACKS;
