/**
 * Music track list. Rules and the full track table live in AUDIO.md.
 * Loop points are in seconds and must match what scripts/make_music.py prints.
 */

export interface TrackDef {
  id: string;
  /** Path under public/, e.g. /assets/music/x.ogg */
  path: string;
  /** Looping tracks: the intro (0 -> loopStart) plays once, then loopStart -> loopEnd repeats. */
  loop?: { start: number; end: number };
}

export const MUSIC_VOLUME = 0.45;
export const MUSIC_FADE_SECONDS = 0.4;
export const MUSIC_MUTED_STORAGE = "bro-fighters:music-muted";

export const TRACKS = {
  menu: { id: "menu", path: "/assets/music/menu-theme.ogg", loop: { start: 12.8, end: 51.2 } },
  "fight-ri-anthem": { id: "fight-ri-anthem", path: "/assets/music/fight-ri-anthem.ogg" },
  "fight-recess-rumble": { id: "fight-recess-rumble", path: "/assets/music/fight-recess-rumble.ogg" },
  "fight-canteen-chaos": { id: "fight-canteen-chaos", path: "/assets/music/fight-canteen-chaos.ogg" },
  "fight-detention-showdown": {
    id: "fight-detention-showdown",
    path: "/assets/music/fight-detention-showdown.ogg",
  },
  "fight-sports-day-sprint": {
    id: "fight-sports-day-sprint",
    path: "/assets/music/fight-sports-day-sprint.ogg",
  },
} satisfies Record<string, TrackDef>;

export type TrackId = keyof typeof TRACKS;

/** Songs play one after another and the list loops; each new fight starts on the next song. */
export const PLAYLISTS = {
  fight: [
    "fight-ri-anthem",
    "fight-recess-rumble",
    "fight-canteen-chaos",
    "fight-detention-showdown",
    "fight-sports-day-sprint",
  ],
} satisfies Record<string, TrackId[]>;

export type PlaylistId = keyof typeof PLAYLISTS;

/** What the game asks for: one looping track, or a playlist. */
export type MusicTarget = "menu" | PlaylistId;
