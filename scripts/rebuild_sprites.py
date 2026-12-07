"""Rebuild a character's sprite sheet from its original art at ONE scale.

Why this exists: the old sheets were packed by squashing every frame into
Template Guy's outline for that frame, so characters shrank to 50-75% in the
middle of a move. This script cuts the poses out of the original art and packs
them all at the same scale, feet on the same line.

Commands (run from the repo root):

    python scripts/rebuild_sprites.py poses  <char-id>   # numbered map of the source art
    python scripts/rebuild_sprites.py pack   <char-id>   # build sheet + write spriteRects
    python scripts/rebuild_sprites.py review <char-id>   # before/after picture
    python scripts/rebuild_sprites.py all    <char-id>   # pack + review

Everything about a character lives in scripts/sprite_manifests/<char-id>.json:

    source      path of the original art (RGB on black)
    oldSheet    path of the backup of the sheet being replaced (for "review")
    oldJson     path of the backup of the old spriteRects (for "review")
    scale       { "pose": <pose name>, "bodyTopY": <source y of the top of the
                head>, "feetY": <source y of the soles> } - the idle pose that
                defines the scale. scale = 111 / (feetY - bodyTopY), so the idle
                body is 112px tall: head top on cell row 28, feet on row 139.
    poses       name -> { "box": [x0,y0,x1,y1] crop in the source (character
                plus any effect that should stay), optional "body":
                [x0,y0,x1,y1] the character alone (defaults to box), optional
                "centerX" / "feetY" overrides in source pixels, optional
                "erase": [[x0,y0,x1,y1], ...] regions to blank out }
    frames      frame id -> { "pose": name, "class": "upright" | "lean" | "low" |
                "air" (how measure_sprites.py judges the frame),
                optional "lift": px the soles sit above the floor line (air
                poses), optional "flip": true }

Rules the packer enforces (TASKS.md Task 3a):
  * one scale per character, never per frame
  * grounded poses: soles on cell row 139 (the renderer's floor line)
  * the cell is centred on the BODY, not on the bounding box, so effects never
    drag the character sideways
  * a pose wider than 96px gets a wider cell; nothing is ever shrunk to fit
  * the cell always keeps row 139 as the floor line, so nothing may be taller
    than 140px above the soles - the packer stops if a pose would be clipped

Needs Python 3 with Pillow, numpy and scipy.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
MANIFESTS = ROOT / "scripts" / "sprite_manifests"

CELL_W = 96
CELL_H = 148
FEET_Y = 139  # must match SPRITE_FEET_Y in src/render/renderer.ts
HEAD_TOP_Y = 28
IDLE_BODY_SPAN = FEET_Y - HEAD_TOP_Y  # 111 -> 112 rows inclusive
SHEET_MAX_W = 1024

# Background removal. The art is RGB on black and the characters wear dark
# clothes, so "delete every dark pixel" would eat suits and hair. Instead:
FLOOD_MAX = 7      # flood from the image border through pixels this dark
PEEL_MAX = 14      # then peel the faint glow ring around each sprite...
PEEL_PASSES = 2    # ...but only this many pixels deep
HOLE_MAX = 2       # enclosed pure-black pockets (between arm and body)...
HOLE_CORE = 5      # ...count as background only if a 5x5 block fits inside
HOLE_SEED_MAX = 12 # darkness limit when filling a hole named in the manifest
SPECK_AREA = 14    # drop leftover dark crumbs smaller than this
SPECK_BRIGHT = 70


# --------------------------------------------------------------------------
# cutting the art off its black background
# --------------------------------------------------------------------------
def cutout(src: Path) -> np.ndarray:
    """Return the source art as RGBA with the black background transparent."""
    rgb = np.asarray(Image.open(src).convert("RGB"))
    mx = rgb.max(axis=2).astype(np.int16)
    four = ndimage.generate_binary_structure(2, 1)

    # 1. flood fill from the border
    dark = mx <= FLOOD_MAX
    labels, _ = ndimage.label(dark, structure=four)
    border = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    border = border[border != 0]
    bg = np.isin(labels, border)

    # 2. peel the dim halo, a limited number of pixels deep
    for _ in range(PEEL_PASSES):
        ring = ndimage.binary_dilation(bg, structure=four) & ~bg
        bg |= ring & (mx <= PEEL_MAX)

    # 3. enclosed background pockets (gap between an arm and the body)
    pocket = (mx <= HOLE_MAX) & ~bg
    core = ndimage.binary_erosion(pocket, structure=np.ones((HOLE_CORE, HOLE_CORE), bool))
    if core.any():
        plabels, _ = ndimage.label(pocket, structure=four)
        keep = np.unique(plabels[core])
        keep = keep[keep != 0]
        holes = np.isin(plabels, keep)
        # only pockets fully ringed by non-black art are real holes; a pocket in
        # the middle of a black suit is the suit. Require a bright rim.
        hl, hn = ndimage.label(holes, structure=four)
        for i in range(1, hn + 1):
            region = hl == i
            rim = ndimage.binary_dilation(region, iterations=2) & ~region
            if np.median(mx[rim]) >= 40:
                bg |= region

    # 4. dark crumbs left floating in the background
    fg = ~bg
    flabels, fn = ndimage.label(fg, structure=np.ones((3, 3), bool))
    if fn:
        idx = np.arange(1, fn + 1)
        areas = ndimage.sum(fg, flabels, idx)
        peaks = ndimage.maximum(mx, flabels, idx)
        crumbs = idx[(areas < SPECK_AREA) & (peaks < SPECK_BRIGHT)]
        if len(crumbs):
            fg &= ~np.isin(flabels, crumbs)

    out = np.dstack([rgb, np.where(fg, 255, 0).astype(np.uint8)])
    return out


def detect_poses(rgba: np.ndarray, merge: int = 7, min_area: int = 150):
    """Find separate drawings in the source: boxes sorted into rows."""
    fg = rgba[..., 3] > 0
    grown = ndimage.binary_dilation(fg, iterations=merge)
    labels, n = ndimage.label(grown)
    boxes = []
    for i, sl in enumerate(ndimage.find_objects(labels), start=1):
        part = (labels[sl] == i) & fg[sl]
        if part.sum() < min_area:
            continue
        ys, xs = np.where(part)
        y0, x0 = sl[0].start + ys.min(), sl[1].start + xs.min()
        y1, x1 = sl[0].start + ys.max() + 1, sl[1].start + xs.max() + 1
        boxes.append([int(x0), int(y0), int(x1), int(y1)])
    # group into rows by vertical centre
    boxes.sort(key=lambda b: (b[1] + b[3]) / 2)
    rows: list[list[list[int]]] = []
    for b in boxes:
        cy = (b[1] + b[3]) / 2
        if rows and abs(cy - np.mean([(r[1] + r[3]) / 2 for r in rows[-1]])) < 55:
            rows[-1].append(b)
        else:
            rows.append([b])
    named = {}
    for r, row in enumerate(rows):
        for c, b in enumerate(sorted(row, key=lambda b: b[0])):
            named[f"r{r}c{c}"] = b
    return named


def checker(w: int, h: int, a=(92, 96, 110), b=(74, 78, 92), size: int = 8) -> Image.Image:
    yy, xx = np.mgrid[0:h, 0:w]
    mask = ((yy // size + xx // size) % 2).astype(bool)
    arr = np.where(mask[..., None], np.array(a, np.uint8), np.array(b, np.uint8)).astype(np.uint8)
    return Image.fromarray(arr, "RGB")


def cmd_poses(char_id: str) -> None:
    manifest = load_manifest(char_id, allow_missing=True)
    src = ROOT / manifest["source"]
    rgba = cutout(src)
    h, w = rgba.shape[:2]
    canvas = checker(w, h)
    canvas.paste(Image.fromarray(rgba, "RGBA"), (0, 0), Image.fromarray(rgba, "RGBA"))
    draw = ImageDraw.Draw(canvas)
    poses = manifest.get("poses") or {
        name: {"box": box} for name, box in detect_poses(rgba).items()
    }
    for name, p in poses.items():
        x0, y0, x1, y1 = p["box"]
        draw.rectangle([x0, y0, x1 - 1, y1 - 1], outline=(255, 60, 200))
        draw.rectangle([x0, y0 - 11, x0 + 6 * len(name) + 3, y0 - 1], fill=(0, 0, 0))
        draw.text((x0 + 2, y0 - 11), name, fill=(255, 255, 0))
    out = ROOT / "art" / "review" / f"{char_id}-source-poses.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out)
    print(f"wrote {out.relative_to(ROOT)}")
    if "poses" not in manifest:
        print(json.dumps(poses, indent=1))


# --------------------------------------------------------------------------
# manifest
# --------------------------------------------------------------------------
def load_manifest(char_id: str, allow_missing: bool = False) -> dict:
    path = MANIFESTS / f"{char_id}.json"
    if not path.exists():
        raise SystemExit(f"no manifest at {path}")
    return json.loads(path.read_text(encoding="utf-8"))


# --------------------------------------------------------------------------
# packing
# --------------------------------------------------------------------------
def scale_rgba(crop: np.ndarray, scale: float) -> np.ndarray:
    """Resize with premultiplied alpha, then snap alpha back to on/off so the
    sprite keeps a hard pixel edge (the existing sheets have no soft fringe)."""
    h, w = crop.shape[:2]
    nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
    f = crop.astype(np.float32) / 255.0
    f[..., :3] *= f[..., 3:4]
    chans = [
        np.asarray(Image.fromarray(f[..., i], "F").resize((nw, nh), Image.LANCZOS))
        for i in range(4)
    ]
    a = np.clip(chans[3], 0, 1)
    solid = a >= 0.5
    safe = np.where(a > 1e-3, a, 1)
    rgb = [np.clip(c / safe, 0, 1) for c in chans[:3]]
    out = np.zeros((nh, nw, 4), np.uint8)
    for i in range(3):
        out[..., i] = np.where(solid, np.round(rgb[i] * 255), 0)
    out[..., 3] = np.where(solid, 255, 0)
    return out


def build_pose(rgba: np.ndarray, pose: dict, scale: float) -> dict:
    """Cut one pose and scale it. Returns the scaled image plus, in scaled
    pixel coordinates, the body rectangle, the body centre and the sole row."""
    x0, y0, x1, y1 = pose["box"]
    crop = rgba[y0:y1, x0:x1].copy()
    for ex0, ey0, ex1, ey1 in pose.get("erase", []):
        crop[max(0, ey0 - y0) : max(0, ey1 - y0), max(0, ex0 - x0) : max(0, ex1 - x0), 3] = 0
        crop[..., :3][crop[..., 3] == 0] = 0
    # "holes": pockets of background fully enclosed by the drawing (the gap
    # between an arm and the body, the inside of a halo). They cannot be found
    # safely by rule - eyes look the same - so each is named by one point
    # inside it and filled from there through near-black pixels only.
    if pose.get("holes"):
        dark = (crop[..., :3].max(axis=2) <= HOLE_SEED_MAX) & (crop[..., 3] > 0)
        labels, _ = ndimage.label(dark, structure=ndimage.generate_binary_structure(2, 1))
        for hx, hy in pose["holes"]:
            lab = labels[hy - y0, hx - x0]
            if lab == 0:
                raise SystemExit(f"hole seed ({hx},{hy}) is not on a near-black pixel")
            crop[labels == lab] = 0
    # "trim": a glowing effect drawn with a dark smudge around it leaves a
    # dirty black rim on a light arena. Peel that rim from the outside in,
    # through pixels no brighter than trim.max, never touching trim.keep
    # boxes (hair, shoes - anything dark that belongs to the character).
    if pose.get("trim"):
        t = pose["trim"]
        solid = crop[..., 3] > 0
        dim = solid & (crop[..., :3].max(axis=2) <= t["max"])
        for kx0, ky0, kx1, ky1 in t.get("keep", []):
            dim[max(0, ky0 - y0) : max(0, ky1 - y0), max(0, kx0 - x0) : max(0, kx1 - x0)] = False
        labels, _ = ndimage.label(dim | ~solid)
        outside = np.unique(labels[~solid])
        crop[np.isin(labels, outside) & solid] = 0
    bx0, by0, bx1, by1 = pose.get("body", pose["box"])
    body_alpha = crop[by0 - y0 : by1 - y0, bx0 - x0 : bx1 - x0, 3] > 0
    if not body_alpha.any():
        raise SystemExit(f"pose body box {pose.get('body')} is empty")
    ys, xs = np.where(body_alpha)
    body_top = by0 + ys.min()
    body_bottom = by0 + ys.max()  # the soles
    feet_y = pose.get("feetY", body_bottom)
    if "centerX" in pose:
        center_x = pose["centerX"]
    else:
        # centre on the torso/hips: the median drawn column of the middle of
        # the body. The median ignores a thin outstretched arm, and effects
        # are kept out by the body box.
        span = ys.max() - ys.min()
        band = (ys >= ys.min() + span * 0.3) & (ys <= ys.min() + span * 0.75)
        center_x = bx0 + float(np.median(xs[band])) + 0.5
    img = scale_rgba(crop, scale)
    return {
        "img": img,
        "center": (center_x - x0) * scale,
        "feet": (feet_y - y0 + 1) * scale,  # row just below the soles
        "body": [
            (bx0 + xs.min() - x0) * scale,
            (body_top - y0) * scale,
            (bx0 + xs.max() + 1 - x0) * scale,
            (body_bottom + 1 - y0) * scale,
        ],
    }


def character_scale(rgba: np.ndarray, manifest: dict) -> float:
    s = manifest["scale"]
    if "value" in s:
        return float(s["value"])
    pose = manifest["poses"][s["pose"]]
    x0, y0, x1, y1 = pose.get("body", pose["box"])
    alpha = rgba[y0:y1, x0:x1, 3] > 0
    ys = np.where(alpha.any(axis=1))[0]
    top = s.get("bodyTopY", y0 + ys.min())
    feet = s.get("feetY", y0 + ys.max())
    return IDLE_BODY_SPAN / (feet - top)


def cmd_pack(char_id: str) -> None:
    manifest = load_manifest(char_id)
    rgba = cutout(ROOT / manifest["source"])
    scale = character_scale(rgba, manifest)
    json_path = ROOT / "src" / "sim" / "characters" / f"{char_id}.json"
    raw = json_path.read_bytes().decode("utf-8")  # keep the file's own line endings
    newline = "\r\n" if "\r\n" in raw else "\n"
    data = json.loads(raw)
    frame_ids = [f["id"] for f in data["frames"]]

    cells = {}
    cache: dict[str, dict] = {}
    for fid, entry in manifest["frames"].items():
        if fid not in frame_ids:
            raise SystemExit(f"{fid} is in the manifest but not in {json_path.name}")
        key = entry["pose"] + ("|flip" if entry.get("flip") else "")
        if key not in cache:
            built = build_pose(rgba, manifest["poses"][entry["pose"]], scale)
            if entry.get("flip"):
                w = built["img"].shape[1]
                built["img"] = built["img"][:, ::-1]
                built["center"] = w - built["center"]
                b = built["body"]
                built["body"] = [w - b[2], b[1], w - b[0], b[3]]
            cache[key] = built
        built = cache[key]
        img = built["img"]
        ih, iw = img.shape[:2]
        lift = int(entry.get("lift", 0))
        # place: soles on FEET_Y (minus lift), body centre on the cell centre
        top = FEET_Y + 1 - lift - int(round(built["feet"]))
        half = max(built["center"], iw - built["center"])
        cell_w = max(CELL_W, int(np.ceil(half)) * 2)
        cell_w += cell_w % 2
        left = cell_w // 2 - int(round(built["center"]))
        cell = np.zeros((CELL_H, cell_w, 4), np.uint8)
        # clip check
        alpha_rows = np.where((img[..., 3] > 0).any(axis=1))[0]
        if top + alpha_rows.min() < 0:
            raise SystemExit(
                f"{fid}: pose is {-(top + alpha_rows.min())}px too tall for the cell "
                f"(art reaches above row 0). Lower the scale or pick another pose."
            )
        if top + alpha_rows.max() >= CELL_H:
            raise SystemExit(f"{fid}: pose reaches below the cell (row {top + alpha_rows.max()}).")
        sy0, dy0 = max(0, -top), max(0, top)
        hh = min(ih - sy0, CELL_H - dy0)
        cell[dy0 : dy0 + hh, left : left + iw] = img[sy0 : sy0 + hh]
        b = built["body"]
        cells[fid] = {
            "cell": cell,
            "key": key + f"|lift{lift}",
            "bodyRect": [
                int(np.floor(b[0])) + left,
                int(np.floor(b[1])) + top,
                int(np.ceil(b[2])) + left,
                int(np.ceil(b[3])) + top,
            ],
            "class": entry.get("class", "upright"),
        }

    # lay the sheet out: identical cells are stored once; rows follow the
    # order of the manifest so the sheet reads idle, walk, run, ...
    placed: dict[str, tuple[int, int]] = {}
    rects: dict[str, list[int]] = {}
    x = y = 0
    last_group = None
    for fid in manifest["frames"]:
        c = cells[fid]
        group = fid.rstrip("0123456789").rstrip("_")
        w = c["cell"].shape[1]
        if c["key"] not in placed:
            if (last_group is not None and group != last_group and x > 0) or x + w > SHEET_MAX_W:
                x, y = 0, y + CELL_H
            placed[c["key"]] = (x, y)
            x += w
            last_group = group
        px, py = placed[c["key"]]
        rects[fid] = [px, py, w, CELL_H]
    sheet_w = max(r[0] + r[2] for r in rects.values())
    sheet_h = max(r[1] + r[3] for r in rects.values())
    sheet = np.zeros((sheet_h, sheet_w, 4), np.uint8)
    for fid, r in rects.items():
        sheet[r[1] : r[1] + r[3], r[0] : r[0] + r[2]] = cells[fid]["cell"]
    out_sheet = ROOT / "public" / data["spriteSheet"].lstrip("/")
    Image.fromarray(sheet, "RGBA").save(out_sheet, optimize=True)

    # write the new spriteRects into the character file, touching nothing else.
    # The character files are plain 2-space JSON; check that re-saving the
    # untouched file reproduces it byte for byte before trusting the rewrite.
    def dump(obj) -> str:
        return json.dumps(obj, indent=2, ensure_ascii=False).replace("\n", newline)

    tail = raw[len(raw.rstrip()):]
    if dump(data) + tail != raw:
        raise SystemExit(f"{json_path.name} is not in the expected 2-space JSON layout; not rewriting it")
    before = json.loads(raw)
    for f in data["frames"]:
        if f["id"] in rects:
            f["spriteRect"] = rects[f["id"]]
    # sanity: nothing but spriteRect values changed
    for fb, fa in zip(before["frames"], data["frames"]):
        fb2, fa2 = dict(fb), dict(fa)
        fb2.pop("spriteRect"), fa2.pop("spriteRect")
        assert fb2 == fa2 and list(fb) == list(fa), fb["id"]
    assert {k: v for k, v in before.items() if k != "frames"} == {k: v for k, v in data.items() if k != "frames"}
    json_path.write_bytes((dump(data) + tail).encode("utf-8"))

    report = {
        "scale": round(scale, 5),
        "sheet": [sheet_w, sheet_h],
        "bodyRects": {fid: c["bodyRect"] for fid, c in cells.items()},
    }
    (MANIFESTS / f"{char_id}.packed.json").write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")
    wide = {fid: r[2] for fid, r in rects.items() if r[2] > CELL_W}
    print(f"{char_id}: scale {scale:.4f}, sheet {sheet_w}x{sheet_h}, {len(placed)} unique cells, "
          f"{len(wide)} wide cell(s) {wide if wide else ''}")
    untouched = [fid for fid in frame_ids if fid not in rects]
    print(f"  frames left as they were: {', '.join(untouched) if untouched else 'none'}")


# --------------------------------------------------------------------------
# before / after picture
# --------------------------------------------------------------------------
STATE_ORDER = [
    "idle", "walk", "run", "jump", "block", "hit", "knockdown",
    "punch1", "punch2", "punch3", "doubleJumpDash", "doubleJumpAttack",
    "special1", "special2",
]
LABELS = {
    "doubleJumpDash": "dash-jump", "doubleJumpAttack": "dash-jump attack",
    "special1": "special 1", "special2": "special 2",
    "punch1": "punch 1", "punch2": "punch 2", "punch3": "punch 3",
}


def strip(sheet: Image.Image, data: dict, frames: list[str], trim: bool = True) -> Image.Image:
    """One animation as a row of frames on a checkerboard, with the floor line
    (green) and the idle head line (red). Empty side margins of wide cells are
    trimmed so the picture stays a sensible width; nothing is rescaled."""
    by_id = {f["id"]: f for f in data["frames"]}
    cells = []
    for fid in frames:
        x, y, w, h = by_id[fid]["spriteRect"]
        cell = sheet.crop((x, y, x + w, y + h))
        if trim:
            cols = np.where((np.asarray(cell)[..., 3] > 0).any(axis=0))[0]
            if len(cols):
                # keep the trim symmetric so the body stays in the middle
                margin = max(0, min(cols[0], w - 1 - cols[-1]) - 6)
                keep_w = max(CELL_W, w - 2 * margin)
                left = (w - keep_w) // 2
                cell = cell.crop((left, 0, left + keep_w, h))
        cells.append(cell)
    gap = 6
    width = sum(c.width for c in cells) + gap * (len(cells) - 1)
    img = checker(width, CELL_H)
    draw = ImageDraw.Draw(img)
    draw.line([0, FEET_Y + 1, width, FEET_Y + 1], fill=(60, 220, 120))
    draw.line([0, HEAD_TOP_Y, width, HEAD_TOP_Y], fill=(230, 90, 90))
    x = 0
    for c in cells:
        img.paste(c, (x, 0), c)
        x += c.width + gap
    return img


def cmd_review(char_id: str) -> None:
    manifest = load_manifest(char_id)
    new_data = json.loads((ROOT / "src" / "sim" / "characters" / f"{char_id}.json").read_text(encoding="utf-8"))
    old_data = json.loads((ROOT / manifest["oldJson"]).read_text(encoding="utf-8"))
    new_sheet = Image.open(ROOT / "public" / new_data["spriteSheet"].lstrip("/")).convert("RGBA")
    old_sheet = Image.open(ROOT / manifest["oldSheet"]).convert("RGBA")

    blocks = []
    for state in STATE_ORDER:
        frames = new_data["states"][state]["frames"]
        blocks.append((LABELS.get(state, state), strip(old_sheet, old_data, frames), strip(new_sheet, new_data, frames)))
    pad, label_w, title_h, head_h = 10, 54, 14, 40
    body_w = max(max(b.width, a.width) for _, b, a in blocks)
    width = pad * 2 + label_w + body_w
    block_h = title_h + CELL_H * 2 + 4 + pad
    height = head_h + block_h * len(blocks)
    out = Image.new("RGB", (width, height), (24, 26, 34))
    draw = ImageDraw.Draw(out)
    draw.text((pad, 6), f"{new_data['name']} - sprite rebuild, before and after (same pixels the game draws, shown 2x)",
              fill=(255, 255, 255))
    draw.text((pad, 20), "red line = top of the idle head, green line = floor. "
              "AFTER: he should be the same size in every frame.", fill=(200, 200, 210))
    y = head_h
    for label, before, after in blocks:
        draw.text((pad, y), label.upper(), fill=(255, 220, 90))
        draw.text((pad, y + title_h + CELL_H // 2 - 5), "BEFORE", fill=(255, 150, 150))
        draw.text((pad, y + title_h + CELL_H + 4 + CELL_H // 2 - 5), "AFTER", fill=(150, 255, 170))
        out.paste(before, (pad + label_w, y + title_h))
        out.paste(after, (pad + label_w, y + title_h + CELL_H + 4))
        y += block_h
    out = out.resize((out.width * 2, out.height * 2), Image.NEAREST)
    dest = ROOT / "art" / "review" / f"{char_id}-before-after.png"
    dest.parent.mkdir(parents=True, exist_ok=True)
    out.save(dest, optimize=True)
    print(f"wrote {dest.relative_to(ROOT)} ({out.width}x{out.height})")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("command", choices=["poses", "pack", "review", "all"])
    ap.add_argument("chars", nargs="+")
    args = ap.parse_args()
    for c in args.chars:
        if args.command == "poses":
            cmd_poses(c)
        if args.command in ("pack", "all"):
            cmd_pack(c)
        if args.command in ("review", "all"):
            cmd_review(c)
    return 0


if __name__ == "__main__":
    sys.exit(main())
