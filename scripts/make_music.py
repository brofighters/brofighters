"""Render Bro Fighters' original chiptune music to .ogg files.

Usage:  python scripts/make_music.py
Needs:  numpy, scipy, and ffmpeg on PATH.
Usage:  python scripts/make_music.py fight     (only the fight playlist)
        python scripts/make_music.py menu fight-recess-rumble   (named tracks)
Output: public/assets/music/*.ogg (+ a stats printout)

Tracks are written as notes here (see AUDIO.md for the track list and rules).
Loop points printed at the end must match src/audio/tracks.ts.
"""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile
from dataclasses import dataclass

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, lfilter

SR = 44100
BPM = 150
STEP = int(round(60 / BPM / 4 * SR))  # one 16th note = 4410 samples at 150 BPM
BAR = 16 * STEP
TAIL = 2 * SR  # extra room for echoes / releases, wrapped back into the loop
RNG = np.random.default_rng(20261207)  # fixed seed: same file every run

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "public", "assets", "music")


# --- synthesis helpers --------------------------------------------------------


def hz(midi: float) -> float:
    return 440.0 * 2 ** ((midi - 69) / 12)


def polyblep(t: np.ndarray, dt: np.ndarray) -> np.ndarray:
    out = np.zeros_like(t)
    a = t < dt
    x = t[a] / dt[a]
    out[a] = x + x - x * x - 1
    b = t > 1 - dt
    x = (t[b] - 1) / dt[b]
    out[b] = x * x + x + x + 1
    return out


def pulse(freq: np.ndarray, duty: float) -> np.ndarray:
    """Band-limited pulse wave; freq is per-sample Hz."""
    dt = freq / SR
    phase = np.cumsum(dt) % 1.0
    wave = np.where(phase < duty, 1.0, -1.0)
    wave += polyblep(phase, dt)
    wave -= polyblep((phase + 1 - duty) % 1.0, dt)
    return wave - (2 * duty - 1)  # remove DC offset


def envelope(n_gate: int, n_total: int, a: float, d: float, s: float, r: float) -> np.ndarray:
    t = np.arange(n_total) / SR
    env = np.empty(n_total)
    na, nd = int(a * SR), int(d * SR)
    env[:] = s
    env[: max(na, 1)] = np.linspace(0, 1, max(na, 1))
    if nd > 0:
        seg = env[na : na + nd]
        env[na : na + nd] = np.linspace(1, s, nd)[: len(seg)]
    gate_level = env[min(n_gate, n_total) - 1]
    rel = t[n_gate:] - t[n_gate] if n_gate < n_total else np.array([])
    if len(rel):
        env[n_gate:] = gate_level * np.exp(-rel / max(r, 1e-4) * 4)
    return env


def tone(midi: float, n_gate: int, duty: float, adsr, vib_depth=0.0, vib_delay=0.12):
    a, d, s, r = adsr
    n_total = n_gate + int(r * SR)
    t = np.arange(n_total) / SR
    semis = np.zeros(n_total)
    if vib_depth:
        ramp = np.clip((t - vib_delay) / 0.15, 0, 1)
        semis = vib_depth * ramp * np.sin(2 * np.pi * 5.5 * t)
    freq = hz(midi) * 2 ** (semis / 12)
    return pulse(freq, duty) * envelope(n_gate, n_total, a, d, s, r)


def lowpass(x: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    b, a = butter(order, cutoff / (SR / 2), btype="low")
    return lfilter(b, a, x)


def highpass(x: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    b, a = butter(order, cutoff / (SR / 2), btype="high")
    return lfilter(b, a, x)


def kick() -> np.ndarray:
    n = int(0.28 * SR)
    t = np.arange(n) / SR
    freq = 45 + 110 * np.exp(-t / 0.035)
    body = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t / 0.11)
    click = RNG.standard_normal(n) * np.exp(-t / 0.003) * 0.3
    return body + click


def snare() -> np.ndarray:
    n = int(0.2 * SR)
    t = np.arange(n) / SR
    noise = highpass(RNG.standard_normal(n), 1500) * np.exp(-t / 0.055)
    body = np.sin(2 * np.pi * 185 * t) * np.exp(-t / 0.04)
    return noise * 0.8 + body * 0.6


def hat(open_: bool = False) -> np.ndarray:
    n = int((0.18 if open_ else 0.05) * SR)
    t = np.arange(n) / SR
    return highpass(RNG.standard_normal(n), 7000, 4) * np.exp(-t / (0.06 if open_ else 0.014))


def crash() -> np.ndarray:
    n = int(1.6 * SR)
    t = np.arange(n) / SR
    return highpass(RNG.standard_normal(n), 4500, 2) * np.exp(-t / 0.45)


# --- the mixer ----------------------------------------------------------------


class Mix:
    def __init__(self, bars: int, step: int = STEP):
        self.step = step
        self.n = bars * 16 * step + TAIL
        self.dry = np.zeros(self.n)  # centre
        self.left = np.zeros(self.n)
        self.right = np.zeros(self.n)
        self.lead_bus = np.zeros(self.n)  # gets the stereo echo

    def add(self, buf: np.ndarray, at: int, gain: float, bus: str = "dry", pan: float = 0.0):
        end = min(self.n, at + len(buf))
        seg = buf[: end - at] * gain
        if bus == "lead":
            self.lead_bus[at:end] += seg
        elif pan == 0.0:
            self.dry[at:end] += seg
        else:
            self.left[at:end] += seg * (1 - pan) / 1.0
            self.right[at:end] += seg * (1 + pan) / 1.0

    def stereo(self) -> np.ndarray:
        d = 3 * self.step  # dotted-8th echo
        echo_r = np.zeros(self.n)
        echo_l = np.zeros(self.n)
        echo_r[d:] += self.lead_bus[:-d] * 0.32
        echo_l[2 * d :] += self.lead_bus[: -2 * d] * 0.18
        echo_r[3 * d :] += self.lead_bus[: -3 * d] * 0.08
        left = self.dry + self.left + self.lead_bus + lowpass(echo_l, 5000)
        right = self.dry + self.right + self.lead_bus + lowpass(echo_r, 5000)
        return np.stack([left, right], axis=1)


# --- "Waiting for the Fight" (menu theme) -----------------------------------------

CHORDS = {
    "Em": (64, 67, 71),
    "C": (60, 64, 67),
    "D": (62, 66, 69),
    "B": (59, 63, 66),
}
BASS_ROOT = {"Em": 40, "C": 36, "D": 38, "B": 35}

# 32 bars. Bars 0-7 intro (plays once), 8-31 loop.
PROG = (
    ["Em", "C", "D", "B"] * 2  # 0-7 intro
    + ["Em", "C", "D", "B"] * 2  # 8-15 main tune
    + ["C", "D", "Em", "Em", "C", "D", "B", "B"]  # 16-23 high tune
    + ["Em", "C", "D", "B"]  # 24-27 breakdown
    + ["Em", "C", "D", "B"]  # 28-31 build
)

# (midi or None for rest, length in 16ths); each bar sums to 16.
E5, F5s, G5, A5, B5, C6, D6 = 76, 78, 79, 81, 83, 84, 86
B4, D5, C5, A4, D5s = 71, 74, 72, 69, 75
TUNE_MAIN = [
    [(E5, 4), (B4, 2), (E5, 2), (G5, 4), (F5s, 2), (E5, 2)],
    [(E5, 4), (D5, 2), (C5, 2), (D5, 4), (E5, 4)],
    [(F5s, 4), (D5, 2), (A4, 2), (D5, 4), (F5s, 2), (A5, 2)],
    [(F5s, 6), (D5s, 2), (B4, 4), (None, 4)],
    [(E5, 2), (E5, 2), (B4, 2), (E5, 2), (G5, 2), (A5, 2), (B5, 4)],
    [(G5, 4), (E5, 2), (C5, 2), (E5, 4), (G5, 4)],
    [(A5, 4), (F5s, 2), (D5, 2), (F5s, 2), (A5, 2), (D6, 4)],
    [(B5, 8), (A5, 2), (G5, 2), (F5s, 2), (D5s, 2)],
]
TUNE_HIGH = [
    [(G5, 3), (G5, 3), (G5, 2), (E5, 4), (G5, 4)],
    [(A5, 3), (A5, 3), (A5, 2), (F5s, 4), (A5, 4)],
    [(B5, 4), (A5, 2), (G5, 2), (F5s, 2), (G5, 2), (E5, 4)],
    [(E5, 8), (B4, 4), (E5, 4)],
    [(G5, 3), (G5, 3), (G5, 2), (C6, 4), (B5, 4)],
    [(A5, 3), (A5, 3), (A5, 2), (D6, 4), (C6, 2), (B5, 2)],
    [(B5, 4), (A5, 2), (F5s, 2), (D5s, 4), (F5s, 4)],
    [(B5, 12), (None, 4)],
]
for tune in (TUNE_MAIN, TUNE_HIGH):
    for i, bar in enumerate(tune):
        assert sum(n for _, n in bar) == 16, (tune is TUNE_MAIN, i)

LEAD_ADSR = (0.005, 0.08, 0.7, 0.07)
ARP_ADSR = (0.002, 0.05, 0.35, 0.03)
BASS_ADSR = (0.003, 0.09, 0.65, 0.03)


def place_tune(mix: Mix, tune, first_bar: int, gain: float, double_low: bool = False):
    for b, bar in enumerate(tune):
        pos = (first_bar + b) * BAR
        for midi, length in bar:
            if midi is not None:
                n_gate = int(length * STEP * 0.9)
                vib = 0.22 if length >= 4 else 0.0
                note = tone(midi, n_gate, 0.25, LEAD_ADSR, vib_depth=vib)
                mix.add(note, pos, gain, bus="lead")
                if double_low:
                    low = tone(midi - 12, n_gate, 0.5, LEAD_ADSR)
                    mix.add(lowpass(low, 2500), pos, gain * 0.45, pan=-0.35)
            pos += length * STEP


def render_menu_theme() -> tuple[np.ndarray, int, int]:
    global RNG
    RNG = np.random.default_rng(20261207)
    bars = len(PROG)
    mix = Mix(bars)
    K, S, H, HO, CR = kick(), snare(), hat(), hat(True), crash()

    for bar, chord in enumerate(PROG):
        start = bar * BAR
        tones = CHORDS[chord]
        arp_notes = [tones[0], tones[1], tones[2], tones[0] + 12]
        breakdown = 24 <= bar <= 27
        build = 28 <= bar <= 31

        # Arpeggio: 16ths cycling up the chord, an octave up in the loud parts.
        lift = 12 if 8 <= bar <= 23 else 0
        arp_gain = 0.085 if not breakdown else 0.11
        for s in range(16):
            midi = arp_notes[s % 4] + lift
            note = tone(midi, int(STEP * 0.7), 0.125, ARP_ADSR)
            mix.add(note, start + s * STEP, arp_gain, pan=0.4)

        # Bass: pumping 8ths (root / octave); long notes in the breakdown.
        root = BASS_ROOT[chord]
        if breakdown:
            note = tone(root, int(BAR * 0.95), 0.5, (0.01, 0.3, 0.8, 0.1))
            mix.add(lowpass(note, 700), start, 0.3)
        else:
            for e in range(8):
                midi = root + (12 if e % 2 else 0)
                note = tone(midi, int(2 * STEP * 0.8), 0.5, BASS_ADSR)
                mix.add(lowpass(note, 900), start + e * 2 * STEP, 0.28)

        # Drums.
        if breakdown:
            continue
        if bar < 4:  # intro, part 1: kick on the 1, hats on 8ths
            mix.add(K, start, 0.5)
            for e in range(8):
                mix.add(H, start + e * 2 * STEP, 0.06 if e % 2 else 0.035)
            continue
        if build:  # snare roll that speeds up into the loop point
            k = bar - 28
            spacing = [4, 2, 1, 1][k]
            for s in range(0, 16, spacing):
                if bar == 31 and s >= 14:
                    break  # two 16ths of silence before the drop
                level = 0.12 + 0.22 * ((k * 16 + s) / 64)
                mix.add(S, start + s * STEP, level)
            if bar < 31:
                for q in range(4):
                    mix.add(K, start + q * 4 * STEP, 0.5)
            continue
        # Full groove (bars 4-23).
        if bar in (8, 16):
            mix.add(CR, start, 0.13)
        for q in range(4):
            mix.add(K, start + q * 4 * STEP, 0.55)
        if bar >= 8 and bar % 2 == 1:
            mix.add(K, start + 14 * STEP, 0.35)
        mix.add(S, start + 4 * STEP, 0.32)
        mix.add(S, start + 12 * STEP, 0.32)
        for s in range(16):
            if s % 4 == 2:
                mix.add(HO if bar >= 8 else H, start + s * STEP, 0.05)
            elif bar >= 8:
                mix.add(H, start + s * STEP, 0.035 if s % 2 else 0.05)
            elif s % 2 == 0:
                mix.add(H, start + s * STEP, 0.05)
        if bar in (7, 15, 23):  # fill into the next section
            for s in (13, 14, 15):
                mix.add(S, start + s * STEP, 0.22)

    # Riser under the build: filtered noise swelling over 4 bars.
    n = 4 * BAR - 2 * STEP
    swell = np.linspace(0, 1, n) ** 2
    riser = highpass(RNG.standard_normal(n), 2000) * swell
    mix.add(riser, 28 * BAR, 0.05)

    place_tune(mix, TUNE_MAIN, 8, 0.2)
    place_tune(mix, TUNE_HIGH, 16, 0.2, double_low=True)

    out = mix.stereo()
    loop_start, loop_end = 8 * BAR, bars * BAR
    # Wrap what rings past the end back onto the loop start, so the seam is clean.
    out[loop_start : loop_start + TAIL] += out[loop_end : loop_end + TAIL]
    out = out[:loop_end]
    return out, loop_start, loop_end


def master(x: np.ndarray) -> np.ndarray:
    x = x / np.max(np.abs(x)) * 1.1
    x = np.tanh(x) / np.tanh(1.1)  # gentle soft clip
    return x * 0.89  # about -1 dBFS peak


def write_ogg(stereo: np.ndarray, name: str, quality: int = 5) -> str:
    os.makedirs(OUT_DIR, exist_ok=True)
    out_path = os.path.join(OUT_DIR, name)
    with tempfile.TemporaryDirectory() as tmp:
        wav_path = os.path.join(tmp, "track.wav")
        wavfile.write(wav_path, SR, (stereo * 32767).astype(np.int16))
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", wav_path, "-c:a", "libvorbis", "-q:a", str(quality), out_path],
            check=True,
        )
    return out_path


def stats(x: np.ndarray, loop_start: int, loop_end: int) -> None:
    mono = x.mean(axis=1)
    print(f"  length {len(x) / SR:.3f} s, loop {loop_start / SR:.3f} -> {loop_end / SR:.3f} s")
    print(f"  peak {np.max(np.abs(x)):.3f}, overall RMS {np.sqrt(np.mean(mono**2)):.3f}")
    for label, a, b in (("intro", 0, 8), ("main", 8, 16), ("high", 16, 24), ("break", 24, 28), ("build", 28, 32)):
        seg = mono[a * BAR : b * BAR]
        print(f"  {label:6s} bars {a:2d}-{b - 1:2d}: RMS {np.sqrt(np.mean(seg**2)):.3f}")
    jump = np.abs(x[loop_end - 1] - x[loop_start]).max()
    step_typ = np.median(np.abs(np.diff(mono)))
    print(f"  loop seam sample jump {jump:.4f} (typical step {step_typ:.4f})")




# --- song engine (fight playlist) ----------------------------------------------

NOTE_BASE = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def nm(name: str) -> int:
    """'F#5' -> 78, 'Bb4' -> 70."""
    rest, acc = name[1:], 0
    while rest and rest[0] in "#b":
        acc += 1 if rest[0] == "#" else -1
        rest = rest[1:]
    return 12 * (int(rest) + 1) + NOTE_BASE[name[0]] + acc


def tune(spec: str) -> list[tuple[int | None, int]]:
    """'E5:4 B4:2 r:4 | ...' -> flat list of (midi or None, length in 16ths).
    Bars are separated by '|' and must each add up to 16."""
    out: list[tuple[int | None, int]] = []
    for chunk in spec.split("|"):
        bar = []
        for tok in chunk.split():
            n, length = tok.split(":")
            bar.append((None if n == "r" else nm(n), int(length)))
        if bar:
            assert sum(l for _, l in bar) == 16, chunk
            out += bar
    return out


def chord(name: str) -> tuple[tuple[int, int, int], int]:
    """'F#m' -> (triad between A3 and G#5, bass root between G#1 and G2)."""
    rest, acc = name[1:], 0
    if rest[:1] in ("#", "b"):
        acc = 1 if rest[0] == "#" else -1
        rest = rest[1:]
    pc = (NOTE_BASE[name[0]] + acc) % 12
    r = 57 + (pc - 9) % 12
    tri = (r, r + (3 if rest.startswith("m") else 4), r + 7)
    bass = 36 + pc
    if bass > 43:
        bass -= 12
    return tri, bass


@dataclass
class Sec:
    chords: list[str]  # one per bar (or two per bar when half=True)
    melody: list[tuple[int | None, int]] | None = None
    drums: str = "full"  # none / intro / build / full / rock / half / fast
    bass: str = "pump"  # pump / long / gallop / drive
    arp: str = "up"  # up / stab / none
    lead_oct: int = 0
    double: bool = False  # add the tune an octave lower underneath
    crash: bool = False
    fill: bool = False  # snare fill in the last bar
    half: bool = False

    @property
    def nbars(self) -> int:
        return len(self.chords) // 2 if self.half else len(self.chords)


def drums_bar(mix: Mix, style: str, start: int, step: int, k: int, nbars: int, kit) -> None:
    K, S, H, HO = kit

    def at(s16: int) -> int:
        return start + s16 * step

    if style == "none":
        return
    if style == "intro":
        mix.add(K, at(0), 0.5)
        if k >= nbars // 2:
            mix.add(K, at(8), 0.45)
            mix.add(S, at(12), 0.25)
        for e in range(8):
            mix.add(H, at(2 * e), 0.06 if e % 2 else 0.035)
        return
    if style == "build":
        spacing = [4, 2, 1, 1][min(3, 4 * k // nbars)]
        for s16 in range(0, 16, spacing):
            if k == nbars - 1 and s16 >= 14:
                break  # two 16ths of silence before the drop
            mix.add(S, at(s16), 0.12 + 0.22 * ((k * 16 + s16) / (nbars * 16)))
        if k < nbars - 1:
            for q in range(4):
                mix.add(K, at(4 * q), 0.5)
        return
    if style == "full":  # four on the floor, 16th hats
        for q in range(4):
            mix.add(K, at(4 * q), 0.55)
        if k % 2 == 1:
            mix.add(K, at(14), 0.35)
        mix.add(S, at(4), 0.32)
        mix.add(S, at(12), 0.32)
        for s16 in range(16):
            if s16 % 4 == 2:
                mix.add(HO, at(s16), 0.05)
            else:
                mix.add(H, at(s16), 0.035 if s16 % 2 else 0.05)
    elif style == "rock":
        for s16 in (0, 8, 10):
            mix.add(K, at(s16), 0.55)
        mix.add(S, at(4), 0.32)
        mix.add(S, at(12), 0.32)
        for e in range(8):
            mix.add(H, at(2 * e), 0.055 if e % 2 == 0 else 0.04)
    elif style == "half":  # heavy half-time
        mix.add(K, at(0), 0.6)
        mix.add(K, at(10), 0.45)
        if k % 2:
            mix.add(K, at(3), 0.35)
        mix.add(S, at(8), 0.4)
        for e in range(8):
            mix.add(HO if e % 4 == 2 else H, at(2 * e), 0.05)
    elif style == "fast":  # punky breakbeat
        mix.add(K, at(0), 0.55)
        mix.add(K, at(6), 0.3)
        mix.add(K, at(10), 0.5)
        mix.add(S, at(4), 0.32)
        mix.add(S, at(12), 0.32)
        for s16 in range(16):
            mix.add(H, at(s16), 0.04 if s16 % 2 else 0.055)


def render_song(bpm: float, sections: list[Sec], tonic: str, seed: int) -> np.ndarray:
    global RNG
    RNG = np.random.default_rng(seed)
    step = int(round(60 / bpm / 4 * SR))
    bar = 16 * step
    total = sum(s.nbars for s in sections) + 2  # + 2 bars of ending
    mix = Mix(total, step)
    kit = (kick(), snare(), hat(), hat(True))
    CR = crash()

    b0 = 0
    for sec in sections:
        for k in range(sec.nbars):
            start = (b0 + k) * bar
            names = sec.chords[2 * k : 2 * k + 2] if sec.half else [sec.chords[k]] * 2
            for h, cname in enumerate(names):
                tri, root = chord(cname)
                hs = start + h * 8 * step
                if sec.arp == "up":
                    arp = [tri[0], tri[1], tri[2], tri[0] + 12]
                    for s16 in range(8):
                        note = tone(arp[s16 % 4] + 12, int(step * 0.7), 0.125, ARP_ADSR)
                        mix.add(note, hs + s16 * step, 0.07, pan=0.4)
                elif sec.arp == "stab":
                    for s16 in (0, 3, 6):
                        for t in tri:
                            note = tone(t + 12, int(step * 1.5), 0.5, (0.002, 0.08, 0.4, 0.05))
                            mix.add(note, hs + s16 * step, 0.035, pan=0.3)
                if sec.bass == "long":
                    note = tone(root, int(8 * step * 0.95), 0.5, (0.01, 0.3, 0.8, 0.1))
                    mix.add(lowpass(note, 700), hs, 0.3)
                elif sec.bass == "pump":
                    for e in range(4):
                        note = tone(root + (12 if e % 2 else 0), int(2 * step * 0.8), 0.5, BASS_ADSR)
                        mix.add(lowpass(note, 900), hs + e * 2 * step, 0.28)
                elif sec.bass == "gallop":
                    for s16 in (0, 2, 3, 4, 6, 7):
                        note = tone(root + (12 if s16 in (3, 7) else 0), int(step * 0.8), 0.5, BASS_ADSR)
                        mix.add(lowpass(note, 900), hs + s16 * step, 0.27)
                elif sec.bass == "drive":
                    for s16 in range(8):
                        note = tone(root, int(step * 0.75), 0.5, BASS_ADSR)
                        mix.add(lowpass(note, 800), hs + s16 * step, 0.25)
            drums_bar(mix, sec.drums, start, step, k, sec.nbars, kit)
            if k == 0 and sec.crash:
                mix.add(CR, start, 0.13)
            if sec.fill and k == sec.nbars - 1 and sec.drums not in ("none", "build"):
                for s16 in (12, 13, 14, 15):
                    mix.add(kit[1], start + s16 * step, 0.16 + 0.03 * (s16 - 12))
        if sec.melody:
            assert sum(l for _, l in sec.melody) <= sec.nbars * 16, "tune longer than its section"
            pos = b0 * bar
            for midi, length in sec.melody:
                if midi is not None:
                    m = midi + sec.lead_oct
                    n_gate = int(length * step * 0.9)
                    vib = 0.22 if length >= 4 else 0.0
                    mix.add(tone(m, n_gate, 0.25, LEAD_ADSR, vib_depth=vib), pos, 0.2, bus="lead")
                    if sec.double:
                        low = tone(m - 12, n_gate, 0.5, LEAD_ADSR)
                        mix.add(lowpass(low, 2500), pos, 0.09, pan=-0.35)
                pos += length * step
        b0 += sec.nbars

    # Ending: the home chord rings out with a crash.
    tri, root = chord(tonic)
    end = b0 * bar
    mix.add(kit[0], end, 0.6)
    mix.add(CR, end, 0.16)
    mix.add(lowpass(tone(root, int(1.5 * bar), 0.5, (0.01, 0.4, 0.7, 0.6)), 700), end, 0.32)
    for t in tri:
        mix.add(tone(t + 12, int(1.5 * bar), 0.5, (0.01, 0.4, 0.5, 0.6)), end, 0.05, pan=0.3)
    mix.add(tone(tri[0] + 24, int(1.5 * bar), 0.25, LEAD_ADSR, vib_depth=0.22), end, 0.2, bus="lead")

    out = mix.stereo()
    fade = int(0.5 * SR)
    out[-fade:] *= np.linspace(1, 0, fade)[:, None]
    return out


# --- RI Institution Anthem (fight remix) ---------------------------------------
# Tune pulled from a YouTube instrumental with Spotify's Basic Pitch, cleaned to
# quarter notes, E major (see AUDIO.md). (midi, length in quarter notes).
# AN APPROXIMATION: Galvin checks it by ear.
RI_ANTHEM_QUARTERS = [
    (61, 1), (57, 1), (64, 1), (66, 1), (68, 2), (71, 2), (68, 2), (68, 2), (64, 2), (64, 2),
    (64, 2), (68, 1), (64, 1), (61, 2), (57, 1), (61, 1), (66, 2), (69, 1), (66, 2), (66, 1),
    (63, 2), (64, 2), (71, 1), (63, 1), (61, 2), (64, 1), (68, 1), (66, 1), (63, 1), (64, 1),
    (59, 2), (66, 2), (63, 1), (64, 2), (69, 1), (61, 2), (61, 2), (66, 2), (66, 2), (64, 1),
    (63, 1), (64, 1), (66, 1), (68, 2), (71, 2), (69, 1), (68, 1), (64, 2), (68, 2), (66, 1),
    (68, 2), (71, 2), (68, 1), (71, 1), (64, 2), (64, 2), (64, 2), (64, 2), (64, 1), (68, 2),
    (59, 1), (57, 1), (68, 1), (64, 1), (59, 2), (59, 2), (59, 1), (68, 1), (64, 2), (63, 2),
    (63, 2), (63, 2), (64, 1), (66, 2), (68, 2), (64, 2), (68, 2), (68, 1), (66, 1), (64, 1),
    (57, 2), (57, 1), (66, 1), (64, 1), (68, 2), (61, 2), (64, 1), (66, 1), (68, 2), (71, 2),
    (71, 2), (73, 1), (68, 2), (68, 2), (68, 2), (64, 2), (64, 2), (64, 1), (64, 2),
]  # 152 beats = 38 bars of 4/4
RI_ANTHEM_CHORDS = [  # one per half bar
    "A", "F#m", "B", "A", "B", "B", "E", "E", "E", "E", "A", "A", "F#m", "F#m", "B", "B",
    "E", "G#m", "C#m", "G#m", "F#m", "A", "B", "B", "E", "E", "C#m", "A", "F#m", "B", "B", "B",
    "E", "E", "C#m", "C#m", "B", "G#m", "B", "E", "E", "E", "E", "B", "E", "E", "E", "E",
    "B", "B", "E", "E", "A", "C#m", "B", "B", "E", "E", "G#m", "G#m", "A", "A", "E", "G#m",
    "A", "A", "B", "C#m", "C#m", "F#m", "E", "E", "B", "E", "E", "E",
]


def song_ri_anthem() -> np.ndarray:
    tune_ = [(m, 4 * q) for m, q in RI_ANTHEM_QUARTERS]
    ch = RI_ANTHEM_CHORDS
    return render_song(132, [
        Sec(["E", "E", "B", "B"], drums="intro"),
        Sec(ch, tune_, drums="rock", half=True, lead_oct=12, crash=True, fill=True),
        Sec(["C#m", "A", "B", "B"], drums="none", bass="long"),
        Sec(["C#m", "A", "B", "B"], drums="build"),
        Sec(ch, tune_, drums="full", half=True, lead_oct=12, double=True, crash=True, bass="drive"),
    ], tonic="E", seed=1)


RUMBLE_A = tune("""
    A4:2 C5:2 E5:4 D5:2 C5:2 E5:4 | F5:4 E5:2 D5:2 C5:4 A4:4 | B4:2 D5:2 G5:4 F5:2 E5:2 D5:4 |
    E5:8 B4:4 r:4 | A4:2 C5:2 E5:4 A5:4 G5:2 E5:2 | F5:4 A5:2 F5:2 C5:4 F5:4 |
    G5:4 F5:2 E5:2 D5:4 B4:4 | B4:2 E5:2 G#5:4 E5:2 G#5:2 B5:4""")
RUMBLE_B = tune("""
    C6:6 A5:2 F5:4 A5:4 | B5:6 G5:2 D5:4 G5:4 | A5:4 E5:2 C5:2 E5:2 A5:2 C6:4 | B5:4 A5:4 E5:8 |
    C6:3 C6:3 A5:2 F5:4 A5:4 | D6:3 D6:3 B5:2 G5:4 B5:4 | E6:4 D6:2 C6:2 B5:4 G#5:4 |
    B5:8 G#5:4 E5:4""")


def song_recess_rumble() -> np.ndarray:
    a = ["Am", "F", "G", "Em", "Am", "F", "G", "E"]
    b = ["F", "G", "Am", "Am", "F", "G", "E", "E"]
    loop4 = ["Am", "F", "G", "E"]
    return render_song(160, [
        Sec(loop4, drums="intro"),
        Sec(a, RUMBLE_A, crash=True),
        Sec(b, RUMBLE_B, crash=True, fill=True),
        Sec(a, RUMBLE_A, double=True, crash=True),
        Sec(b, RUMBLE_B, double=True, fill=True),
        Sec(loop4, drums="none", bass="long"),
        Sec(loop4, drums="build"),
        Sec(a, RUMBLE_A, double=True, crash=True, bass="drive"),
        Sec(b, RUMBLE_B, double=True, crash=True, bass="drive"),
    ], tonic="Am", seed=2)


CANTEEN_A = tune("""
    F#5:2 A5:2 F#5:2 D5:2 A4:4 D5:4 | E5:2 C#5:2 A4:2 C#5:2 E5:4 A5:4 |
    F#5:2 D5:2 B4:2 D5:2 F#5:4 B5:4 | A5:4 G5:2 F#5:2 E5:8 |
    F#5:2 A5:2 D6:4 C#6:2 B5:2 A5:4 | G5:2 F#5:2 E5:4 C#5:4 A4:4 |
    B4:2 D5:2 G5:4 F#5:2 E5:2 D5:4 | E5:4 C#5:4 A4:4 r:4""")
CANTEEN_B = tune("""
    B5:3 A5:3 G5:2 D5:4 G5:4 | C#6:3 B5:3 A5:2 E5:4 A5:4 | A5:4 F#5:4 C#5:4 F#5:4 |
    D6:6 B5:2 F#5:8 | G5:2 G5:2 B5:4 E5:2 G5:2 B5:4 | A5:2 A5:2 C#6:4 E5:2 A5:2 C#6:4 |
    D6:4 A5:2 F#5:2 D5:4 F#5:4 | D5:12 r:4""")


def song_canteen_chaos() -> np.ndarray:
    a = ["D", "A", "Bm", "G", "D", "A", "G", "A"]
    b = ["G", "A", "F#m", "Bm", "Em", "A", "D", "D"]
    return render_song(140, [
        Sec(["D", "A", "G", "A"], drums="intro", bass="gallop", arp="stab"),
        Sec(a, CANTEEN_A, drums="rock", bass="gallop", arp="stab", crash=True),
        Sec(b, CANTEEN_B, drums="rock", bass="gallop", crash=True, fill=True),
        Sec(a, CANTEEN_A, drums="rock", bass="gallop", arp="stab", double=True, crash=True),
        Sec(b, CANTEEN_B, drums="rock", bass="gallop", double=True, fill=True),
        Sec(["Bm", "G", "D", "A"], drums="none", bass="long"),
        Sec(["Bm", "G", "Em", "A"], drums="build"),
        Sec(a, CANTEEN_A, drums="full", bass="gallop", arp="stab", double=True, crash=True),
        Sec(b, CANTEEN_B, drums="full", bass="gallop", double=True, crash=True),
    ], tonic="D", seed=3)


DETENTION_A = tune("""
    C5:4 G4:4 C5:2 D5:2 Eb5:4 | D5:4 C5:4 G4:8 | Ab4:4 C5:4 Eb5:4 F5:2 Eb5:2 | D5:8 Bb4:8 |
    C5:4 G5:4 F5:2 Eb5:2 D5:2 C5:2 | Eb5:4 D5:4 C5:8 | Ab5:4 G5:4 F5:4 Eb5:4 |
    D5:4 B4:4 G4:8""")
DETENTION_B = tune("""
    C6:8 Ab5:4 Eb5:4 | D6:8 Bb5:4 F5:4 | G5:4 Eb5:4 C5:4 G5:4 | G5:16 |
    Ab5:4 G5:4 Ab5:4 C6:4 | Bb5:4 Ab5:4 Bb5:4 D6:4 | B5:8 G5:4 D5:4 | G5:12 r:4""")


def song_detention_showdown() -> np.ndarray:
    a = ["Cm", "Cm", "Ab", "Bb", "Cm", "Cm", "Ab", "G"]
    b = ["Ab", "Bb", "Cm", "Cm", "Ab", "Bb", "G", "G"]
    return render_song(120, [
        Sec(["Cm", "Cm", "Ab", "G"], drums="intro", bass="drive"),
        Sec(a, DETENTION_A, drums="half", bass="drive", crash=True),
        Sec(b, DETENTION_B, drums="half", bass="drive", crash=True, fill=True),
        Sec(a, DETENTION_A, drums="half", bass="drive", double=True, crash=True),
        Sec(b, DETENTION_B, drums="half", bass="drive", double=True, fill=True),
        Sec(["Ab", "Bb", "Cm", "G"], drums="none", bass="long"),
        Sec(["Ab", "Bb", "Cm", "G"], drums="build"),
        Sec(a, DETENTION_A, drums="full", bass="drive", double=True, crash=True),
        Sec(b, DETENTION_B, drums="full", bass="drive", double=True, crash=True),
    ], tonic="Cm", seed=4)


SPRINT_A = tune("""
    G5:2 B5:2 D6:2 B5:2 G5:4 D5:4 | F#5:2 A5:2 D6:2 A5:2 F#5:4 D5:4 |
    E5:2 G5:2 B5:2 G5:2 E5:2 G5:2 B5:4 | C6:4 B5:2 A5:2 G5:4 E5:4 |
    D5:2 G5:2 B5:4 A5:2 G5:2 B5:4 | A5:2 F#5:2 D5:4 F#5:2 A5:2 D6:4 |
    E6:4 D6:2 C6:2 B5:2 A5:2 G5:4 | A5:8 F#5:4 D5:4""")
SPRINT_B = tune("""
    B5:4 B5:2 A5:2 G5:4 E5:4 | C6:4 C6:2 B5:2 A5:4 E5:4 | D6:4 D6:2 C6:2 B5:4 G5:4 | A5:12 r:4 |
    E5:2 G5:2 B5:2 E6:2 D6:4 B5:4 | C6:2 E6:2 C6:2 G5:2 E5:4 G5:4 | F#5:4 A5:4 D6:4 C6:4 |
    B5:4 A5:4 F#5:4 D5:4""")


def song_sports_day_sprint() -> np.ndarray:
    a = ["G", "D", "Em", "C", "G", "D", "C", "D"]
    b = ["Em", "C", "G", "D", "Em", "C", "D", "D"]
    return render_song(172, [
        Sec(["G", "D", "C", "D"], drums="intro"),
        Sec(a, SPRINT_A, drums="fast", crash=True),
        Sec(b, SPRINT_B, drums="full", crash=True, fill=True),
        Sec(a, SPRINT_A, drums="fast", double=True, crash=True),
        Sec(b, SPRINT_B, drums="full", double=True, fill=True),
        Sec(["Em", "C", "D", "D"], drums="none", bass="long"),
        Sec(["Em", "C", "D", "D"], drums="build"),
        Sec(a, SPRINT_A, drums="fast", double=True, crash=True, bass="drive"),
        Sec(b, SPRINT_B, drums="full", double=True, crash=True, bass="drive"),
        Sec(a, SPRINT_A, drums="full", double=True, crash=True, bass="drive"),
    ], tonic="G", seed=5)


FIGHT_SONGS = {
    "fight-ri-anthem": song_ri_anthem,
    "fight-recess-rumble": song_recess_rumble,
    "fight-canteen-chaos": song_canteen_chaos,
    "fight-detention-showdown": song_detention_showdown,
    "fight-sports-day-sprint": song_sports_day_sprint,
}


def main(argv: list[str]) -> int:
    wanted = argv or ["menu", "fight"]
    if "fight" in wanted:
        wanted = [w for w in wanted if w != "fight"] + list(FIGHT_SONGS)
    total = 0.0
    for name in wanted:
        print(f"{name}.ogg")
        if name == "menu":
            raw, ls, le = render_menu_theme()
            final = master(raw)
            stats(final, ls, le)
            path = write_ogg(final, "menu-theme.ogg")
        else:
            final = master(FIGHT_SONGS[name]())
            mono = final.mean(axis=1)
            print(f"  length {len(final) / SR:.2f} s, peak {np.max(np.abs(final)):.3f}, "
                  f"RMS {np.sqrt(np.mean(mono**2)):.3f}")
            total += len(final) / SR
            path = write_ogg(final, f"{name}.ogg", quality=3)
        print(f"  wrote {path} ({os.path.getsize(path) / 1024:.0f} KB)")
    if total:
        print(f"fight songs total: {total / 60:.2f} min")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
