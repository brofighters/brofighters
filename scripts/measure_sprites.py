"""Measure every sprite frame of a character against its idle pose.

Usage:
    python scripts/measure_sprites.py lawyer-vd pope-benedict-max
    python scripts/measure_sprites.py lawyer-vd --sheet art/lawyer-vd/old-sheet.png --json old.json

For each frame it prints the height of the drawn pixels, that height as a
percentage of the idle pose, and the "feet line" (the lowest drawn row inside
the cell). Every frame is drawn 1:1 with cell row 139 on the floor, so a
grounded pose must have its feet line at 139.

Frames are judged by the pose class recorded in the packing manifest
(scripts/sprite_manifests/<char>.json) when one exists:
    upright  -> height within 12% of idle, feet at 139
    lean     -> a forward-leaning run or a crouched fighting stance: height
                75%-112% of idle, feet at 139 (still catches a squashed frame)
    low      -> crouch / lunge / kneel / lying: feet at 139, height not judged
    air      -> airborne art: nothing judged except that it is not tiny
Without a manifest every frame is reported and nothing is judged.

Exit code is 1 if any judged frame fails, so this can gate a build.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
FEET_Y = 139
UPRIGHT_TOLERANCE = 0.12
LEAN_MIN = 0.75
ALPHA_MIN = 128


def frame_stats(sheet: np.ndarray, rect, body=None) -> dict | None:
    """Measure the drawn pixels of one cell. `body` (cell coordinates) limits
    the measurement to the character, leaving out papers, sparks and dust."""
    x, y, w, h = rect
    if w <= 0 or h <= 0:
        return None
    cell = sheet[y : y + h, x : x + w, 3] >= ALPHA_MIN
    if body is not None:
        mask = np.zeros_like(cell)
        mask[max(0, body[1]) : body[3], max(0, body[0]) : body[2]] = True
        cell = cell & mask
    if not cell.any():
        return {"empty": True}
    rows = np.where(cell.any(axis=1))[0]
    cols = np.where(cell.any(axis=0))[0]
    return {
        "empty": False,
        "top": int(rows[0]),
        "feet": int(rows[-1]),
        "height": int(rows[-1] - rows[0] + 1),
        "left": int(cols[0]),
        "right": int(cols[-1]),
        "area": int(cell.sum()),
    }


def measure(char_id: str, sheet_path: Path | None, json_path: Path | None, quiet: bool = False):
    json_path = json_path or ROOT / "src" / "sim" / "characters" / f"{char_id}.json"
    data = json.loads(json_path.read_text(encoding="utf-8"))
    sheet_path = sheet_path or ROOT / "public" / data["spriteSheet"].lstrip("/")
    sheet = np.asarray(Image.open(sheet_path).convert("RGBA"))

    manifest_path = ROOT / "scripts" / "sprite_manifests" / f"{char_id}.json"
    classes: dict[str, str] = {}
    body_rects: dict[str, list[int]] = {}
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        for fid, entry in manifest["frames"].items():
            classes[fid] = entry.get("class", "upright")
        report_path = ROOT / "scripts" / "sprite_manifests" / f"{char_id}.packed.json"
        if report_path.exists():
            body_rects = json.loads(report_path.read_text(encoding="utf-8")).get("bodyRects", {})

    frames = {f["id"]: f for f in data["frames"]}
    # Heights are measured on the sheet's own pixels. Where the packer recorded
    # which part of the cell is the character, effects are left out.
    idle = frame_stats(sheet, frames["idle0"]["spriteRect"], body_rects.get("idle0"))
    idle_h = idle["height"]

    rows = []
    failures = []
    for fid, f in frames.items():
        s = frame_stats(sheet, f["spriteRect"], body_rects.get(fid))
        if s is None:
            rows.append((fid, "placeholder (no art)", ""))
            continue
        if s["empty"]:
            rows.append((fid, "EMPTY CELL", "FAIL"))
            failures.append(fid)
            continue
        h = s["height"]
        ratio = h / idle_h
        cls = classes.get(fid)
        verdict = ""
        if cls == "upright":
            ok = abs(ratio - 1) <= UPRIGHT_TOLERANCE and s["feet"] == FEET_Y
            verdict = "ok" if ok else "FAIL"
        elif cls == "lean":
            ok = LEAN_MIN <= ratio <= 1 + UPRIGHT_TOLERANCE and s["feet"] == FEET_Y
            verdict = "ok" if ok else "FAIL"
        elif cls == "low":
            verdict = "ok" if s["feet"] == FEET_Y else "FAIL"
        elif cls == "air":
            verdict = "ok" if ratio >= 0.5 else "FAIL"
        if verdict == "FAIL":
            failures.append(fid)
        rows.append(
            (
                fid,
                f"height {h:3d}px = {ratio * 100:5.1f}% of idle | feet line y={s['feet']:3d} | "
                f"cell {f['spriteRect'][2]:3d}px wide | {cls or '-':7s}",
                verdict,
            )
        )

    if not quiet:
        print(f"\n== {char_id}  ({sheet_path.relative_to(ROOT) if sheet_path.is_relative_to(ROOT) else sheet_path}) ==")
        print(f"idle0: height {idle_h}px, head top y={idle['top']}, feet line y={idle['feet']}")
        for fid, text, verdict in rows:
            print(f"  {fid:11s} {text} {verdict}")
        print(f"  -> {len(failures)} failing frame(s)" + (": " + ", ".join(failures) if failures else ""))
    return failures


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("chars", nargs="+")
    ap.add_argument("--sheet", type=Path, help="measure this sheet instead of the live one (single character only)")
    ap.add_argument("--json", type=Path, help="character JSON to read spriteRects from")
    args = ap.parse_args()
    bad = 0
    for c in args.chars:
        bad += len(measure(c, args.sheet, args.json))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
