"""Cut Galvin's generated RI enemy art into game sprite sheets.

Usage (from the repo root):
    python scripts/pack_ri_sprites.py               # all three enemies
    python scripts/pack_ri_sprites.py ri-teacher    # just one
    python scripts/pack_ri_sprites.py --review      # also writes art/review/ri-*-in-cells.png

Source art (RI-ENEMY-ART.md): one sheet per look, poses on a regular grid
(6 columns, N rows) on black. Each grid slot is one pose; anything drawn in a
slot (a flying file, glasses, a detention slip) belongs to that pose. The
biggest drawing in the slot is the body, used for centring and the feet line.

Why not scripts/rebuild_sprites.py directly: students and prefects come in a
boy and a girl version that the renderer swaps by fighter id
(`spriteVariants`), so both sheets of a character must share ONE set of
spriteRects. This script packs every look of a character into the same cell
layout (each cell as wide as the widest look needs). It reuses
rebuild_sprites.py's background removal, scaling and pose cutting, so the
rules are the same: one scale per sheet, soles on cell row 139, nothing shrunk
to fit.

Knockdown frames are grounded too (lowest pixel on row 139): the engine's
height value lifts them during the fall.

Writes: public/sprites/<sheet>.png, the spriteRect values in
src/sim/characters/<id>.json (nothing else in that file),
scripts/sprite_manifests/<id>.json (frame classes for measure_sprites.py) and
<id>.packed.json (body boxes).
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).resolve().parent))
import rebuild_sprites as rb  # noqa: E402

ROOT = rb.ROOT
CELL_W, CELL_H, FEET_Y = rb.CELL_W, rb.CELL_H, rb.FEET_Y
SHEET_MAX_W = 1024

# Idle height in game pixels (head top to soles). Bros are 112.
# Students are teenagers, prefects a bit older, the teacher an adult.
TARGET_IDLE = {"ri-student": 106, "ri-prefect": 110, "ri-teacher": 116}

# Each look: source art, grid rows, output sheet (the first look is the
# character's spriteSheet, the rest its spriteVariants, in order).
LOOKS = {
    "ri-student": [
        ("art/ri-student/ri-student-sprites-source.png", 4, "/sprites/ri-student-row-sheet.png"),
        ("art/ri-student/ri-student-girl-sprites-source.png", 4, "/sprites/ri-student-girl-row-sheet.png"),
    ],
    "ri-prefect": [
        ("art/ri-prefect/ri-prefect-sprites-source.png", 6, "/sprites/ri-prefect-row-sheet.png"),
        ("art/ri-prefect/ri-prefect-girl-sprites-source.png", 6, "/sprites/ri-prefect-girl-row-sheet.png"),
    ],
    "ri-teacher": [
        ("art/ri-teacher/ri-teacher-sprites-source.png", 5, "/sprites/ri-teacher-row-sheet.png"),
    ],
}
GRID_COLS = 6

# frame id -> (grid slot "r<row>c<col>", measure class). Rows follow the
# prompts in RI-ENEMY-ART.md.
STUDENT = {
    "idle0": ("r0c0", "upright"), "idle1": ("r0c1", "upright"), "idle2": ("r0c2", "upright"),
    "block0": ("r0c3", "upright"), "hit0": ("r0c4", "lean"), "hit1": ("r0c5", "lean"),
    **{f"walk{i}": (f"r1c{i}", "upright") for i in range(6)},
    "p1_0": ("r2c0", "upright"), "p1_1": ("r2c1", "upright"), "p1_2": ("r2c2", "upright"),
    "p2_0": ("r2c3", "upright"), "p2_1": ("r2c4", "upright"), "p2_2": ("r2c5", "upright"),
    "kd0": ("r3c0", "low"), "kd1": ("r3c1", "low"), "kd2": ("r3c2", "low"),
    "kd3": ("r3c3", "low"), "kd4": ("r3c4", "low"),
}
# The run row has 6 poses; the game's run loop is 8 frames, so two repeat.
RUN_SLOTS = ["r2c0", "r2c1", "r2c2", "r2c3", "r2c4", "r2c5", "r2c2", "r2c3"]
PREFECT = {
    "idle0": ("r0c0", "upright"), "idle1": ("r0c1", "upright"), "idle2": ("r0c2", "upright"),
    "block0": ("r0c3", "upright"), "hit0": ("r0c4", "lean"), "hit1": ("r0c5", "lean"),
    **{f"walk{i}": (f"r1c{i}", "upright") for i in range(6)},
    **{f"run{i}": (slot, "lean") for i, slot in enumerate(RUN_SLOTS)},
    # the generated jab row drew the fist already out in slot 0, so the
    # wind-up uses the guard pose from slot 2
    "p1_0": ("r3c2", "upright"), "p1_1": ("r3c1", "upright"), "p1_2": ("r3c2", "upright"),
    "p2_0": ("r3c3", "upright"), "p2_1": ("r3c4", "upright"), "p2_2": ("r3c5", "upright"),
    # uppercut: crouches and the raised fist are judged on the feet line only
    "p3_0": ("r4c0", "low"), "p3_1": ("r4c1", "low"), "p3_2": ("r4c2", "low"),
    "p3_3": ("r4c3", "low"), "p3_4": ("r4c4", "low"), "p3_5": ("r4c5", "upright"),
    "kd0": ("r5c0", "low"), "kd1": ("r5c1", "low"), "kd2": ("r5c2", "low"),
    "kd3": ("r5c3", "low"), "kd4": ("r5c4", "low"),
}
TEACHER = {
    # r0c0 is drawn without the file; the idle loop uses the two file poses
    # so the file doesn't blink in and out.
    "idle0": ("r0c1", "upright"), "idle1": ("r0c2", "upright"), "idle2": ("r0c1", "upright"),
    "block0": ("r0c3", "upright"), "hit0": ("r0c4", "lean"), "hit1": ("r0c5", "lean"),
    **{f"walk{i}": (f"r1c{i}", "upright") for i in range(6)},
    "p3_0": ("r2c0", "low"), "p3_1": ("r2c1", "lean"), "p3_2": ("r2c2", "lean"), "p3_5": ("r2c3", "upright"),
    "sp_w": ("r3c0", "upright"), "sp_1": ("r3c1", "upright"), "sp_r": ("r3c2", "lean"),
    "kd0": ("r4c0", "low"), "kd1": ("r4c1", "low"), "kd2": ("r4c2", "low"),
    "kd3": ("r4c3", "low"), "kd4": ("r4c4", "low"),
}
FRAMES = {"ri-student": STUDENT, "ri-prefect": PREFECT, "ri-teacher": TEACHER}


def grid_poses(rgba: np.ndarray, rows: int) -> dict[str, dict]:
    """Every drawing, assigned to its grid slot by its centre. Returns
    slot -> {"box": union of everything in the slot, "body": biggest piece}."""
    h, w = rgba.shape[:2]
    fg = rgba[..., 3] > 0
    # join a sprite's own bits (a gap in an outline) but not neighbours
    grown = ndimage.binary_dilation(fg, iterations=3)
    labels, _ = ndimage.label(grown)
    slots: dict[str, list] = {}
    for i, sl in enumerate(ndimage.find_objects(labels), start=1):
        part = (labels[sl] == i) & fg[sl]
        area = int(part.sum())
        if area < 40:
            continue
        ys, xs = np.where(part)
        box = [sl[1].start + int(xs.min()), sl[0].start + int(ys.min()),
               sl[1].start + int(xs.max()) + 1, sl[0].start + int(ys.max()) + 1]
        cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
        col = min(GRID_COLS - 1, int(cx / (w / GRID_COLS)))
        row = min(rows - 1, int(cy / (h / rows)))
        slots.setdefault(f"r{row}c{col}", []).append((area, box))
    out = {}
    for slot, parts in slots.items():
        parts.sort(reverse=True)
        body = parts[0][1]
        box = [min(p[1][0] for p in parts), min(p[1][1] for p in parts),
               max(p[1][2] for p in parts), max(p[1][3] for p in parts)]
        out[slot] = {"box": box, "body": body, "pieces": len(parts)}
    return out


def idle_height(rgba: np.ndarray, pose: dict) -> int:
    x0, y0, x1, y1 = pose["body"]
    rows = np.where((rgba[y0:y1, x0:x1, 3] > 0).any(axis=1))[0]
    return int(rows[-1] - rows[0] + 1)


def place(built: dict) -> tuple[int, int, int]:
    """(needed cell width, image left offset inside that width, image top)."""
    img = built["img"]
    ih, iw = img.shape[:2]
    top = FEET_Y + 1 - int(round(built["feet"]))
    half = max(built["center"], iw - built["center"])
    cell_w = max(CELL_W, int(np.ceil(half)) * 2)
    cell_w += cell_w % 2
    rows = np.where((img[..., 3] > 0).any(axis=1))[0]
    if top + rows.min() < 0:
        raise SystemExit(f"pose is {-(top + rows.min())}px too tall for the cell; lower TARGET_IDLE")
    return cell_w, top, ih


def pack(char_id: str, review: bool) -> list[str]:
    frames = FRAMES[char_id]
    looks = []
    for src, rows, sheet in LOOKS[char_id]:
        rgba = rb.cutout(ROOT / src)
        poses = grid_poses(rgba, rows)
        needed = {slot for slot, _ in frames.values()}
        missing = sorted(needed - set(poses))
        if missing:
            raise SystemExit(f"{src}: no drawing found in slot(s) {missing}")
        scale = TARGET_IDLE[char_id] / idle_height(rgba, poses[frames["idle0"][0]])
        built = {slot: rb.build_pose(rgba, poses[slot], scale) for slot in sorted(needed)}
        looks.append({"src": src, "sheet": sheet, "poses": poses, "scale": scale, "built": built})

    # one layout for every look: a slot's cell is as wide as its widest look
    slot_w = {}
    for slot in {s for s, _ in frames.values()}:
        slot_w[slot] = max(place(look["built"][slot])[0] for look in looks)

    order = list(frames)  # manifest order: idle, block, hit, walk, ... rows
    placed: dict[str, tuple[int, int]] = {}
    rects: dict[str, list[int]] = {}
    x = y = 0
    last_group = None
    for fid in order:
        slot = frames[fid][0]
        group = fid.rstrip("0123456789").rstrip("_")
        w = slot_w[slot]
        if slot not in placed:
            if (last_group is not None and group != last_group and x > 0) or x + w > SHEET_MAX_W:
                x, y = 0, y + CELL_H
            placed[slot] = (x, y)
            x += w
            last_group = group
        px, py = placed[slot]
        rects[fid] = [px, py, w, CELL_H]
    sheet_w = max(r[0] + r[2] for r in rects.values())
    sheet_h = max(r[1] + r[3] for r in rects.values())

    body_rects: dict[str, list[int]] = {}
    for li, look in enumerate(looks):
        sheet = np.zeros((sheet_h, sheet_w, 4), np.uint8)
        for slot, (px, py) in placed.items():
            b = look["built"][slot]
            img = b["img"]
            _, top, ih = place(b)
            w = slot_w[slot]
            left = w // 2 - int(round(b["center"]))
            cell = np.zeros((CELL_H, w, 4), np.uint8)
            sy0, dy0 = max(0, -top), max(0, top)
            hh = min(ih - sy0, CELL_H - dy0)
            cell[dy0:dy0 + hh, left:left + img.shape[1]] = img[sy0:sy0 + hh]
            sheet[py:py + CELL_H, px:px + w] = cell
            # body box per frame = union over looks, so measure_sprites.py
            # judges every look's sheet against a box that holds its body
            bb = b["body"]
            r = [int(np.floor(bb[0])) + left, int(np.floor(bb[1])) + top,
                 int(np.ceil(bb[2])) + left, int(np.ceil(bb[3])) + top]
            for fid, (s, _) in frames.items():
                if s == slot:
                    old = body_rects.get(fid, r)
                    body_rects[fid] = [min(old[0], r[0]), min(old[1], r[1]), max(old[2], r[2]), max(old[3], r[3])]
        out = ROOT / "public" / look["sheet"].lstrip("/")
        Image.fromarray(sheet, "RGBA").save(out, optimize=True)
        print(f"{char_id}: wrote {out.relative_to(ROOT)} ({sheet_w}x{sheet_h}, scale {look['scale']:.4f})")

    write_rects(char_id, rects, looks)
    manifest = {
        "packer": "scripts/pack_ri_sprites.py",
        "looks": [{"source": l["src"], "sheet": l["sheet"], "scale": round(l["scale"], 5),
                   "poses": {k: {"box": v["box"], "body": v["body"]} for k, v in sorted(l["poses"].items())}}
                  for l in looks],
        "frames": {fid: {"pose": slot, "class": cls} for fid, (slot, cls) in frames.items()},
    }
    (rb.MANIFESTS / f"{char_id}.json").write_text(json.dumps(manifest, indent=1) + "\n", encoding="utf-8")
    (rb.MANIFESTS / f"{char_id}.packed.json").write_text(json.dumps({
        "sheet": [sheet_w, sheet_h], "bodyRects": body_rects}, indent=1) + "\n", encoding="utf-8")
    wide = {fid: r[2] for fid, r in rects.items() if r[2] > CELL_W}
    print(f"  {len(placed)} cells, wide cells: {wide or 'none'}")
    if review:
        write_review(char_id, rects, looks)
    return [l["sheet"] for l in looks]


def write_rects(char_id: str, rects: dict, looks: list) -> None:
    """Set spriteRect (and spriteSheet / spriteVariants) in the character
    JSON, touching nothing else, keeping its line endings."""
    path = ROOT / "src" / "sim" / "characters" / f"{char_id}.json"
    raw = path.read_bytes().decode("utf-8")
    nl = "\r\n" if "\r\n" in raw else "\n"
    data = json.loads(raw)
    before = json.loads(raw)
    for f in data["frames"]:
        if f["id"] not in rects:
            raise SystemExit(f"{char_id}: frame {f['id']} has no pose")
        f["spriteRect"] = rects[f["id"]]
    data["spriteSheet"] = looks[0]["sheet"]
    variants = [l["sheet"] for l in looks[1:]]
    if variants:
        data["spriteVariants"] = variants
    # keep key order: spriteVariants right after spriteSheet
    ordered = {}
    for k, v in data.items():
        if k == "spriteVariants":
            continue
        ordered[k] = v
        if k == "spriteSheet" and variants:
            ordered["spriteVariants"] = variants
    for fb, fa in zip(before["frames"], ordered["frames"]):
        a, b = dict(fb), dict(fa)
        a.pop("spriteRect"), b.pop("spriteRect")
        assert a == b, fb["id"]
    keep = {"frames", "spriteSheet", "spriteVariants"}
    assert {k: v for k, v in before.items() if k not in keep} == {k: v for k, v in ordered.items() if k not in keep}
    text = json.dumps(ordered, indent=2, ensure_ascii=False).replace("\n", nl)
    tail = raw[len(raw.rstrip()):]
    path.write_bytes((text + tail).encode("utf-8"))


def write_review(char_id: str, rects: dict, looks: list) -> None:
    """Every frame of every look on grass, 2x, labelled, with the floor line."""
    zoom = 2
    fids = list(rects)
    row_h = (CELL_H - 10) * zoom
    widths = [rects[f][2] * zoom for f in fids]
    img = Image.new("RGBA", (sum(widths), row_h * len(looks)), (64, 112, 64, 255))
    d = ImageDraw.Draw(img)
    for li, look in enumerate(looks):
        sheet = Image.open(ROOT / "public" / look["sheet"].lstrip("/"))
        x = 0
        for fid, w in zip(fids, widths):
            r = rects[fid]
            cell = sheet.crop((r[0], r[1] + 10, r[0] + r[2], r[1] + r[3])).resize((w, row_h), Image.NEAREST)
            img.alpha_composite(cell, (x, li * row_h))
            fy = li * row_h + (FEET_Y - 10 + 1) * zoom
            d.line([(x, fy), (x + w - 1, fy)], fill=(255, 220, 0, 160))
            d.line([(x, li * row_h), (x, li * row_h + row_h)], fill=(40, 70, 40, 255))
            d.text((x + 3, li * row_h + 2), fid, fill=(255, 255, 255, 255))
            x += w
    out = ROOT / "art" / "review" / f"{char_id}-in-cells.png"
    img.save(out)
    print(f"  review: {out.relative_to(ROOT)}")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("chars", nargs="*", default=list(LOOKS))
    ap.add_argument("--review", action="store_true")
    args = ap.parse_args()
    for c in args.chars:
        pack(c, args.review)
    return 0


if __name__ == "__main__":
    sys.exit(main())
