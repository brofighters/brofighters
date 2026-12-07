"""Render Bro Fighters' original chiptune music to .ogg files.

Usage:  python scripts/make_music.py
Needs:  numpy, scipy, and ffmpeg on PATH.
Output: public/assets/music/menu-theme.ogg (+ a stats printout)

Tracks are written as notes here (see AUDIO.md for the track list and rules).
Loop points printed at the end must match src/audio/tracks.ts.
"""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile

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
    def __init__(self, bars: int):
        self.n = bars * BAR + TAIL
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
        d = 3 * STEP  # dotted-8th echo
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


def write_ogg(stereo: np.ndarray, name: str) -> str:
    os.makedirs(OUT_DIR, exist_ok=True)
    out_path = os.path.join(OUT_DIR, name)
    with tempfile.TemporaryDirectory() as tmp:
        wav_path = os.path.join(tmp, "track.wav")
        wavfile.write(wav_path, SR, (stereo * 32767).astype(np.int16))
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", wav_path, "-c:a", "libvorbis", "-q:a", "5", out_path],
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


def main() -> int:
    print("menu-theme.ogg")
    raw, ls, le = render_menu_theme()
    final = master(raw)
    stats(final, ls, le)
    path = write_ogg(final, "menu-theme.ogg")
    print(f"  wrote {path} ({os.path.getsize(path) / 1024:.0f} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
