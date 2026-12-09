"""Draw the Raffles Institution enemy sprites (students and prefects, boys and girls).

Usage:
    python scripts/draw_ri_sprites.py            # writes the 4 sheets + manifests
    python scripts/draw_ri_sprites.py --preview  # also writes art/review/ri-uniforms-preview.png

There is no source art for these enemies: every frame is drawn here from a
simple skeleton (hip, knees, feet, shoulders, elbows, fists, head) posed by
angles. The uniform follows LEVEL-1-1.md "The RI uniform".

Each sheet uses the cell layout the enemy JSON already declares (96x148 cells,
spriteRect values are NOT changed by this script). Every frame is drawn facing
right, centred at x=48, with its lowest pixel on row 139 (the feet line the
renderer puts on the floor). Knockdown frames are grounded too: the engine's
height lifts them during the fall.

Drawing is done at 4x and shrunk, so edges are smooth but the silhouette is
crisp (alpha is snapped to 0 or 255).
"""
from __future__ import annotations

import argparse
import json
import math
from dataclasses import dataclass, field, replace
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SS = 4  # supersample factor
CELL_W, CELL_H = 96, 148
FEET_Y = 139
OL = 1.1  # outline thickness in 1x pixels

# ---------------------------------------------------------------- palette
OUTLINE = (24, 24, 32, 255)
SHIRT = (246, 246, 242, 255)
SHIRT_BACK = (206, 210, 214, 255)
SHIRT_FOLD = (214, 218, 222, 255)
TROUSERS = (238, 237, 232, 255)
TROUSERS_BACK = (198, 199, 196, 255)
BELT = (30, 30, 34, 255)
BUCKLE = (176, 180, 186, 255)
SKIRT = (14, 118, 76, 255)
SKIRT_BACK = (9, 84, 54, 255)
SKIRT_PLEAT = (7, 74, 47, 255)
CREST = (16, 96, 62, 255)
TIE = (12, 86, 56, 255)
TIE_STRIPE = (210, 210, 205, 255)
BADGE = (226, 186, 64, 255)
HAIR = (26, 24, 30, 255)
HAIR_SHINE = (70, 66, 80, 255)
EYE = (20, 20, 26, 255)
MOUTH = (120, 40, 40, 255)
SNEAKER = (240, 240, 240, 255)
SNEAKER_BACK = (196, 196, 200, 255)
SNEAKER_SOLE = (130, 130, 140, 255)
SNEAKER_STRIPE = (40, 52, 96, 255)
SHOE_BLACK = (34, 34, 40, 255)
SHOE_BLACK_BACK = (22, 22, 26, 255)
SOCK = (244, 244, 244, 255)
SOCK_BACK = (204, 204, 206, 255)


@dataclass(frozen=True)
class Look:
    """Who is being drawn."""

    girl: bool
    prefect: bool
    skin: tuple
    skin_back: tuple


LOOKS = {
    "ri-student": Look(False, False, (226, 178, 132, 255), (190, 144, 104, 255)),
    "ri-student-girl": Look(True, False, (240, 196, 160, 255), (204, 160, 128, 255)),
    "ri-prefect": Look(False, True, (214, 164, 118, 255), (178, 132, 94, 255)),
    "ri-prefect-girl": Look(True, True, (232, 186, 148, 255), (196, 150, 116, 255)),
}


@dataclass(frozen=True)
class Pose:
    """Angles in degrees. Legs and arms: 0 = straight down, positive swings the
    limb forward (toward facing). Torso: 0 = upright, positive leans forward.
    `fl`/`bl` = front / back leg (thigh, shin); `fa`/`ba` = front / back arm
    (upper, fore). `rot` rotates the whole figure (negative = falling back)."""

    fl: tuple = (12.0, -2.0)
    bl: tuple = (-14.0, -6.0)
    fa: tuple = (30.0, 130.0)
    ba: tuple = (18.0, 124.0)
    lean: float = 4.0
    head_tilt: float = 0.0
    rot: float = 0.0
    face: str = "angry"  # angry | hurt | out | shout
    shoulder_shift: float = 0.0  # + moves the back shoulder forward (cross punch)
    fist_open: bool = False


# ---------------------------------------------------------------- geometry
THIGH, SHIN = 21.0, 20.0
TORSO = 25.0
UPPER, FORE = 13.0, 12.5
HEAD_R = 15.0  # head is an ellipse, ~30x31


def polar(origin, length, deg):
    """Point `length` away from origin at `deg` from straight down, forward = +x."""
    r = math.radians(deg)
    return (origin[0] + length * math.sin(r), origin[1] + length * math.cos(r))


def up_polar(origin, length, deg):
    """Point `length` above origin, leaning `deg` forward."""
    r = math.radians(deg)
    return (origin[0] + length * math.sin(r), origin[1] - length * math.cos(r))


def skeleton(p: Pose) -> dict:
    hip = (0.0, 0.0)
    j = {"hip": hip}
    j["neck"] = up_polar(hip, TORSO, p.lean)
    j["head"] = up_polar(j["neck"], HEAD_R + 1.0, p.lean + p.head_tilt)
    # shoulders: front shoulder slightly ahead, back shoulder slightly behind
    nx, ny = j["neck"]
    j["fsh"] = (nx + 2.5, ny + 3.0)
    j["bsh"] = (nx - 3.0 + p.shoulder_shift, ny + 2.5)
    for side, (u, f) in (("f", p.fa), ("b", p.ba)):
        el = polar(j[side + "sh"], UPPER, u)
        j[side + "el"] = el
        j[side + "fist"] = polar(el, FORE, f)
    for side, (t, s) in (("f", p.fl), ("b", p.bl)):
        hp = (hip[0] + (2.5 if side == "f" else -2.5), hip[1])
        j[side + "hp"] = hp
        kn = polar(hp, THIGH, t)
        j[side + "kn"] = kn
        j[side + "an"] = polar(kn, SHIN, s)
    if p.rot:
        r = math.radians(p.rot)
        c, s_ = math.cos(r), math.sin(r)
        # positive rot = clockwise on screen (y down), i.e. falling forward
        j = {k: (x * c - y * s_, x * s_ + y * c) for k, (x, y) in j.items()}
    return j


# ---------------------------------------------------------------- drawing
class Canvas:
    def __init__(self, width: int = CELL_W):
        self.img = Image.new("RGBA", (width * SS, CELL_H * SS), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.img)
        self.ox = 0.0
        self.oy = 0.0

    def P(self, pt):
        return ((pt[0] + self.ox) * SS, (pt[1] + self.oy) * SS)

    def capsule(self, a, b, w, color):
        a, b = self.P(a), self.P(b)
        ws = w * SS
        self.d.line([a, b], fill=color, width=max(1, int(round(ws))))
        for x, y in (a, b):
            self.d.ellipse([x - ws / 2, y - ws / 2, x + ws / 2, y + ws / 2], fill=color)

    def circle(self, c, r, color):
        x, y = self.P(c)
        rs = r * SS
        self.d.ellipse([x - rs, y - rs, x + rs, y + rs], fill=color)

    def ellipse(self, c, rx, ry, color):
        x, y = self.P(c)
        self.d.ellipse([x - rx * SS, y - ry * SS, x + rx * SS, y + ry * SS], fill=color)

    def poly(self, pts, color):
        self.d.polygon([self.P(p) for p in pts], fill=color)

    def line(self, a, b, w, color):
        self.d.line([self.P(a), self.P(b)], fill=color, width=max(1, int(round(w * SS))))


def lerp(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


def offset_poly(pts, grow):
    """Grow a convex-ish polygon outward from its centroid by `grow` px."""
    cx = sum(p[0] for p in pts) / len(pts)
    cy = sum(p[1] for p in pts) / len(pts)
    out = []
    for x, y in pts:
        dx, dy = x - cx, y - cy
        n = math.hypot(dx, dy) or 1.0
        out.append((x + dx / n * grow, y + dy / n * grow))
    return out


class Part:
    """A group of shapes outlined together, then filled together, so joints
    inside one part have no line across them."""

    def __init__(self):
        self.ops = []

    def capsule(self, a, b, w, color, outline=True):
        self.ops.append(("capsule", a, b, w, color, outline))

    def circle(self, c, r, color, outline=True):
        self.ops.append(("circle", c, r, color, outline))

    def ellipse(self, c, rx, ry, color, outline=True):
        self.ops.append(("ellipse", c, rx, ry, color, outline))

    def poly(self, pts, color, outline=True):
        self.ops.append(("poly", pts, color, outline))

    def line(self, a, b, w, color):
        self.ops.append(("line", a, b, w, color, False))

    def draw(self, cv: Canvas):
        for op in self.ops:
            if not op[-1]:
                continue
            kind = op[0]
            if kind == "capsule":
                cv.capsule(op[1], op[2], op[3] + 2 * OL, OUTLINE)
            elif kind == "circle":
                cv.circle(op[1], op[2] + OL, OUTLINE)
            elif kind == "ellipse":
                cv.ellipse(op[1], op[2] + OL, op[3] + OL, OUTLINE)
            elif kind == "poly":
                cv.poly(offset_poly(op[1], OL), OUTLINE)
        for op in self.ops:
            kind = op[0]
            if kind == "capsule":
                cv.capsule(op[1], op[2], op[3], op[4])
            elif kind == "circle":
                cv.circle(op[1], op[2], op[3])
            elif kind == "ellipse":
                cv.ellipse(op[1], op[2], op[3], op[4])
            elif kind == "poly":
                cv.poly(op[1], op[2])
            elif kind == "line":
                cv.line(op[1], op[2], op[3], op[4])


def unit(a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = math.hypot(dx, dy) or 1.0
    return dx / n, dy / n


def foot_dir(j, side):
    """Feet point forward, perpendicular to the shin, so they follow a tumble."""
    ux, uy = unit(j[side + "kn"], j[side + "an"])
    # rotate shin direction -90 degrees (screen coords): forward along the floor
    return (uy, -ux) if uy >= 0 else (-uy, ux)


def leg_part(j, side, look: Look, back: bool) -> Part:
    p = Part()
    hp, kn, an = j[side + "hp"], j[side + "kn"], j[side + "an"]
    fx, fy = foot_dir(j, side)
    toe = (an[0] + fx * 6.5, an[1] + fy * 6.5)
    heel = (an[0] - fx * 2.0, an[1] - fy * 2.0)
    if look.girl:
        skin = look.skin_back if back else look.skin
        sock = SOCK_BACK if back else SOCK
        shoe = SHOE_BLACK_BACK if back else SHOE_BLACK
        p.capsule(hp, kn, 7.0, skin)
        p.capsule(kn, an, 6.0, skin)
        p.capsule(lerp(kn, an, 0.62), an, 6.4, sock)
        p.capsule(heel, toe, 5.2, shoe)
    else:
        cloth = TROUSERS_BACK if back else TROUSERS
        shoe = SNEAKER_BACK if back else SNEAKER
        p.capsule(hp, kn, 9.0, cloth)
        p.capsule(kn, an, 8.0, cloth)
        p.capsule(heel, toe, 5.4, shoe)
        # sole and stripe
        nx, ny = -fy, fx  # normal pointing "down" from the foot line
        if ny < 0:
            nx, ny = -nx, -ny
        p.line((heel[0] + nx * 2.2, heel[1] + ny * 2.2), (toe[0] + nx * 2.2, toe[1] + ny * 2.2), 1.2, SNEAKER_SOLE)
        mid = lerp(heel, toe, 0.45)
        p.line((mid[0] - nx * 1.6, mid[1] - ny * 1.6), (mid[0] + fx * 2.5 + nx * 0.6, mid[1] + fy * 2.5 + ny * 0.6), 1.0, SNEAKER_STRIPE)
    return p


def arm_part(j, side, look: Look, back: bool, pose: Pose) -> Part:
    p = Part()
    sh, el, fist = j[side + "sh"], j[side + "el"], j[side + "fist"]
    skin = look.skin_back if back else look.skin
    shirt = SHIRT_BACK if back else SHIRT
    p.capsule(el, fist, 5.0, skin)
    p.capsule(sh, el, 5.6, skin)
    # short sleeve over the top 60% of the upper arm, flared a little
    p.capsule(sh, lerp(sh, el, 0.62), 8.2, shirt)
    p.circle(fist, 3.6 if not pose.fist_open else 3.2, skin)
    return p


def torso_part(j, look: Look, pose: Pose) -> Part:
    p = Part()
    hip, neck = j["hip"], j["neck"]
    ux, uy = unit(hip, neck)  # up the spine
    nx, ny = -uy, ux  # spine turned 90 degrees: points forward, turns with the body

    def at(base, fwd, along):
        return (base[0] + nx * fwd + ux * along, base[1] + ny * fwd + uy * along)

    sh_w = 10.5
    hip_w = 8.5
    shirt = [at(neck, -sh_w + 0.5, 1.5), at(neck, sh_w - 0.5, 1.5), at(neck, sh_w, -2.0),
             at(hip, hip_w + 1.0, 2.0), at(hip, hip_w, -1.0), at(hip, -hip_w, -1.0),
             at(hip, -hip_w - 1.0, 2.0), at(neck, -sh_w, -2.0)]
    p.poly(shirt, SHIRT)
    # shirt fold shadow along the back edge
    p.poly([at(neck, -sh_w + 0.6, -2.0), at(neck, -sh_w + 3.2, -3.0), at(hip, -hip_w + 2.4, 1.0),
            at(hip, -hip_w + 0.6, 0.0)], SHIRT_FOLD, outline=False)
    # button placket
    p.line(at(neck, 2.0, -3.0), at(hip, 2.4, 2.0), 0.7, SHIRT_FOLD)
    # collar: two small flaps
    p.poly([at(neck, -3.5, 1.8), at(neck, 2.0, -3.8), at(neck, -1.0, -0.2)], SHIRT)
    p.poly([at(neck, 6.5, 1.8), at(neck, 2.5, -3.8), at(neck, 4.8, -0.6)], SHIRT)
    # crest on the left chest (the side nearer the viewer in this 3/4 view)
    p.ellipse(at(neck, 5.5, -9.0), 1.4, 1.8, CREST, outline=False)
    if look.prefect:
        p.poly([at(neck, 0.8, -2.0), at(neck, 4.4, -2.0), at(neck, 5.2, -16.0), at(neck, 2.6, -18.5),
                at(neck, 0.0, -16.0)], TIE)
        p.line(at(neck, 0.8, -6.5), at(neck, 4.6, -8.5), 0.8, TIE_STRIPE)
        p.line(at(neck, 0.5, -11.5), at(neck, 4.9, -13.5), 0.8, TIE_STRIPE)
        p.poly([at(neck, -7.5, -6.5), at(neck, -3.0, -6.5), at(neck, -3.0, -10.0), at(neck, -7.5, -10.0)], BADGE)
    if look.girl:
        # pleated knee-length skirt hung from the waist
        spread = abs(j["fkn"][0] - j["bkn"][0])
        hem = 19.0
        half_top = hip_w + 0.6
        half_hem = 11.5 + min(5.0, spread * 0.18)
        skirt = [at(hip, -half_top, 2.6), at(hip, half_top, 2.6), at(hip, half_hem, -hem),
                 at(hip, -half_hem, -hem)]
        p.poly(skirt, SKIRT)
        for k in (-0.55, -0.18, 0.2, 0.58):
            p.line(at(hip, half_top * k, 1.8), at(hip, half_hem * k * 1.05, -hem + 0.8), 0.7, SKIRT_PLEAT)
        p.poly([at(hip, -half_top, 2.6), at(hip, -half_top + 2.0, 2.6), at(hip, -half_hem + 2.5, -hem),
                at(hip, -half_hem, -hem)], SKIRT_BACK, outline=False)
    else:
        # tucked shirt: belt across the waist
        p.poly([at(hip, -hip_w - 0.6, 3.2), at(hip, hip_w + 0.6, 3.2), at(hip, hip_w + 0.6, 0.6),
                at(hip, -hip_w - 0.6, 0.6)], BELT)
        p.poly([at(hip, 2.4, 3.0), at(hip, 5.2, 3.0), at(hip, 5.2, 0.8), at(hip, 2.4, 0.8)], BUCKLE, outline=False)
        # trouser seat so the legs join the waist cleanly
        p.poly([at(hip, -hip_w, 0.8), at(hip, hip_w, 0.8), at(hip, hip_w - 0.5, -5.0),
                at(hip, -hip_w + 0.5, -5.0)], TROUSERS)
    return p


def head_part(j, look: Look, pose: Pose) -> Part:
    p = Part()
    c = j["head"]
    tilt = math.radians(pose.lean + pose.head_tilt + pose.rot)
    ux, uy = math.sin(tilt), -math.cos(tilt)  # up
    fx, fy = -uy, ux  # forward

    def at(fwd, up):
        return (c[0] + fx * fwd + ux * up, c[1] + fy * fwd + uy * up)

    # neck
    p.capsule(j["neck"], at(0.0, -10.0), 5.0, look.skin)
    if look.girl:
        # ponytail behind the head, drawn first so the head covers its root
        p.capsule(at(-12.0, 4.0), at(-17.5, -6.0), 6.5, HAIR)
        p.circle(at(-18.0, -8.0), 3.6, HAIR)
    p.ellipse(c, HEAD_R - 0.5, HEAD_R, look.skin)
    # ear
    p.ellipse(at(-3.5, -1.0), 2.2, 3.0, look.skin)
    # hair cap (top and back of the head)
    if look.girl:
        cap = [at(-15.5, -4.0), at(-15.8, 4.0), at(-12.0, 11.5), at(-4.0, 15.6), at(5.0, 15.4),
               at(12.0, 11.5), at(15.2, 5.0), at(14.0, 1.0), at(8.0, 5.5), at(2.0, 6.0), at(-1.0, 3.0),
               at(-6.0, 3.0), at(-8.0, -6.0)]
    else:
        cap = [at(-15.2, -3.0), at(-15.5, 4.0), at(-13.0, 10.5), at(-8.0, 14.6), at(-3.0, 16.6),
               at(2.0, 15.4), at(6.0, 16.8), at(10.5, 13.8), at(14.0, 10.5), at(15.4, 5.0),
               at(12.0, 4.4), at(9.0, 6.6), at(6.0, 4.0), at(2.0, 5.6), at(-1.0, 3.0), at(-6.0, 2.0),
               at(-9.0, -5.0)]
    p.poly(cap, HAIR, outline=False)
    p.line(at(-6.0, 12.0), at(4.0, 13.5), 1.2, HAIR_SHINE)
    p.ellipse(at(-3.5, -1.0), 1.9, 2.7, look.skin, outline=False)  # ear over the hair
    # face (front half)
    ex1, ex2 = 4.2, 10.4
    if pose.face == "out":
        for ex in (ex1, ex2):
            p.line(at(ex - 1.5, -0.5), at(ex + 1.5, -3.5), 0.9, EYE)
            p.line(at(ex - 1.5, -3.5), at(ex + 1.5, -0.5), 0.9, EYE)
        p.line(at(6.0, -8.5), at(9.5, -8.5), 0.9, MOUTH)
    elif pose.face == "hurt":
        for ex in (ex1, ex2):
            p.line(at(ex - 1.7, -1.0), at(ex + 1.7, -2.6), 1.0, EYE)
        p.ellipse(at(7.6, -8.4), 1.6, 1.4, MOUTH, outline=False)
    else:
        for ex in (ex1, ex2):
            p.ellipse(at(ex, -2.2), 1.15, 1.9, EYE, outline=False)
            p.ellipse(at(ex + 0.3, -1.6), 0.45, 0.55, (255, 255, 255, 255), outline=False)
        # eyebrows slanting down toward the nose: an angry baddie
        p.line(at(ex1 - 2.0, 2.4), at(ex1 + 1.6, 1.0), 1.0, EYE)
        p.line(at(ex2 - 1.4, 1.0), at(ex2 + 2.2, 2.2), 1.0, EYE)
        if look.girl:
            p.line(at(ex2 + 1.2, -1.2), at(ex2 + 2.4, -0.2), 0.6, EYE)
        if pose.face == "shout":
            p.ellipse(at(8.2, -8.6), 2.0, 1.8, MOUTH, outline=False)
        else:
            p.line(at(6.0, -8.6), at(10.0, -8.0), 0.9, MOUTH)
    # fringe over the forehead
    if look.girl:
        p.poly([at(-2.0, 4.0), at(4.0, 6.5), at(11.0, 7.0), at(14.6, 4.4), at(12.5, 2.5), at(7.0, 4.2),
                at(2.0, 3.5)], HAIR, outline=False)
    else:
        p.poly([at(-1.0, 4.5), at(3.0, 3.0), at(6.0, 5.0), at(9.5, 3.4), at(13.0, 4.8), at(15.0, 6.0),
                at(12.0, 8.0), at(4.0, 8.0)], HAIR, outline=False)
    return p


def render(pose: Pose, look: Look) -> Image.Image:
    j = skeleton(pose)
    cv = Canvas()
    # first pass on a scratch canvas to find the lowest point, then shift
    parts = [
        arm_part(j, "b", look, True, pose),
        leg_part(j, "b", look, True),
        leg_part(j, "f", look, False),
        torso_part(j, look, pose),
        head_part(j, look, pose),
        arm_part(j, "f", look, False, pose),
    ]
    # probe on a wide canvas so nothing is clipped while measuring
    probe = Canvas(CELL_W * 3)
    probe.ox, probe.oy = 48.0 + CELL_W, 80.0
    for part in parts:
        part.draw(probe)
    small = shrink(probe.img, CELL_W * 3)
    bbox = small.getbbox()
    lowest = bbox[3] - 1 if bbox else FEET_Y
    cx = (bbox[0] + bbox[2]) / 2 - CELL_W if bbox else 48
    if bbox and bbox[2] - bbox[0] > CELL_W - 2:
        print(f"  WARNING pose is {bbox[2] - bbox[0]} px wide, cell is {CELL_W}")
    # centre on the hips for standing frames, on the drawn box for lying ones
    shift_x = 0.0 if abs(pose.rot) < 25 else 48 - cx
    cv.ox, cv.oy = 48.0 + shift_x, 80.0 + (FEET_Y - lowest)
    for part in parts:
        part.draw(cv)
    return shrink(cv.img)


def shrink(img: Image.Image, width: int = CELL_W) -> Image.Image:
    small = img.resize((width, CELL_H), Image.Resampling.BOX)
    px = small.load()
    for y in range(CELL_H):
        for x in range(width):
            r, g, b, a = px[x, y]
            px[x, y] = (r, g, b, 255) if a >= 120 else (0, 0, 0, 0)
    return small


# ---------------------------------------------------------------- poses
def walk_pose(i: int, n: int = 6) -> Pose:
    ph = 2 * math.pi * i / n
    s = math.sin(ph)
    knee_f = max(0.0, math.sin(ph + math.pi / 2)) * 22
    knee_b = max(0.0, math.sin(ph - math.pi / 2)) * 22
    return Pose(
        fl=(24 * s, 24 * s - knee_f),
        bl=(-24 * s, -24 * s - knee_b),
        fa=(-22 * s + 8, -22 * s + 62),
        ba=(22 * s - 4, 22 * s + 56),
        lean=5.0,
    )


def run_pose(i: int, n: int = 8) -> Pose:
    ph = 2 * math.pi * i / n
    s = math.sin(ph)
    knee_f = max(0.0, math.sin(ph + math.pi / 2)) * 55 + 12
    knee_b = max(0.0, math.sin(ph - math.pi / 2)) * 55 + 12
    return Pose(
        fl=(40 * s + 6, 40 * s + 6 - knee_f),
        bl=(-40 * s + 6, -40 * s + 6 - knee_b),
        fa=(-50 * s + 10, -50 * s + 100),
        ba=(50 * s + 10, 50 * s + 100),
        lean=16.0,
        face="shout",
    )


IDLE = [
    Pose(ba=(46.0, 150.0), shoulder_shift=4.0),
    Pose(fl=(16.0, -6.0), bl=(-17.0, -10.0), fa=(32.0, 134.0), ba=(48.0, 152.0), lean=5.0, shoulder_shift=4.0),
    Pose(fl=(14.0, -4.0), bl=(-15.5, -8.0), fa=(31.0, 132.0), ba=(47.0, 151.0), lean=4.5, shoulder_shift=4.0),
]

BLOCK = Pose(fl=(18.0, -8.0), bl=(-18.0, -12.0), fa=(70.0, 172.0), ba=(62.0, 160.0), lean=-2.0,
             head_tilt=8.0, face="hurt", shoulder_shift=2.0)

HIT = [
    Pose(fl=(6.0, -4.0), bl=(-20.0, -6.0), fa=(-30.0, 10.0), ba=(-40.0, 0.0), lean=-14.0, head_tilt=-12.0,
         face="hurt", fist_open=True),
    Pose(fl=(10.0, -2.0), bl=(-24.0, -8.0), fa=(-40.0, -10.0), ba=(-55.0, -20.0), lean=-20.0, head_tilt=-16.0,
         face="hurt", fist_open=True),
]

KNOCKDOWN = [
    Pose(fl=(30.0, 10.0), bl=(10.0, -10.0), fa=(-60.0, -30.0), ba=(-80.0, -50.0), lean=-10.0, head_tilt=-6.0,
         rot=-30.0, face="hurt", fist_open=True),
    Pose(fl=(70.0, 20.0), bl=(50.0, 0.0), fa=(-40.0, -10.0), ba=(-60.0, -30.0), lean=-4.0, head_tilt=16.0,
         rot=-58.0, face="hurt", fist_open=True),
    Pose(fl=(85.0, 20.0), bl=(65.0, 0.0), fa=(-20.0, 10.0), ba=(-40.0, -10.0), lean=0.0, head_tilt=22.0,
         rot=-78.0, face="hurt", fist_open=True),
    Pose(fl=(80.0, 0.0), bl=(62.0, -15.0), fa=(10.0, 30.0), ba=(-20.0, 0.0), lean=0.0, head_tilt=24.0,
         rot=-88.0, face="out", fist_open=True),
    # lying on the back, knees up, chin tucked (keeps the body inside the 96 px cell)
    Pose(fl=(78.0, -30.0), bl=(62.0, -42.0), fa=(20.0, 50.0), ba=(10.0, 30.0), lean=0.0, head_tilt=24.0,
         rot=-90.0, face="out", fist_open=True),
]

# punch1: front-hand jab
P1 = [
    Pose(fl=(18.0, -4.0), bl=(-18.0, -8.0), fa=(-30.0, 110.0), ba=(24.0, 132.0), lean=-2.0),
    Pose(fl=(28.0, 0.0), bl=(-22.0, -10.0), fa=(84.0, 88.0), ba=(20.0, 126.0), lean=14.0, face="shout"),
    Pose(fl=(22.0, -2.0), bl=(-20.0, -8.0), fa=(50.0, 100.0), ba=(22.0, 128.0), lean=8.0),
]
# punch2: back-hand cross, shoulders turn into it
P2 = [
    Pose(fl=(20.0, -4.0), bl=(-20.0, -8.0), fa=(34.0, 138.0), ba=(-34.0, 104.0), lean=-3.0),
    Pose(fl=(30.0, 2.0), bl=(-24.0, -12.0), fa=(22.0, 140.0), ba=(84.0, 88.0), lean=16.0, face="shout",
         shoulder_shift=7.0),
    Pose(fl=(24.0, -2.0), bl=(-22.0, -10.0), fa=(30.0, 134.0), ba=(48.0, 100.0), lean=9.0, shoulder_shift=3.0),
]
# punch3 (prefect): crouch, then a rising uppercut
P3 = [
    Pose(fl=(30.0, -14.0), bl=(-28.0, -24.0), fa=(10.0, 70.0), ba=(30.0, 130.0), lean=14.0),
    Pose(fl=(38.0, -22.0), bl=(-34.0, -32.0), fa=(-20.0, 40.0), ba=(30.0, 128.0), lean=20.0),
    Pose(fl=(28.0, -6.0), bl=(-26.0, -14.0), fa=(70.0, 150.0), ba=(20.0, 120.0), lean=10.0, face="shout"),
    Pose(fl=(18.0, 0.0), bl=(-18.0, -6.0), fa=(150.0, 172.0), ba=(10.0, 110.0), lean=0.0, head_tilt=-6.0,
         face="shout"),
    Pose(fl=(16.0, -2.0), bl=(-18.0, -6.0), fa=(130.0, 160.0), ba=(14.0, 116.0), lean=2.0, face="shout"),
    Pose(fl=(14.0, -2.0), bl=(-15.0, -6.0), fa=(60.0, 130.0), ba=(18.0, 124.0), lean=4.0),
]


def poses_for(char_id: str) -> dict[str, tuple[Pose, str]]:
    """frame id -> (pose, measure class)."""
    out: dict[str, tuple[Pose, str]] = {}
    for i, p in enumerate(IDLE):
        out[f"idle{i}"] = (p, "upright")
    for i in range(6):
        out[f"walk{i}"] = (walk_pose(i), "upright")
    out["block0"] = (BLOCK, "upright")
    for i, p in enumerate(HIT):
        out[f"hit{i}"] = (p, "upright")
    for i, p in enumerate(KNOCKDOWN):
        out[f"kd{i}"] = (p, "low")
    for i, p in enumerate(P1):
        out[f"p1_{i}"] = (p, "upright")
    for i, p in enumerate(P2):
        out[f"p2_{i}"] = (p, "upright")
    if char_id == "ri-prefect":
        for i in range(8):
            out[f"run{i}"] = (run_pose(i), "lean")
        for i, p in enumerate(P3):
            out[f"p3_{i}"] = (p, "lean")
    return out


def build(char_id: str, variant: str, sheet_name: str) -> tuple[Image.Image, dict]:
    data = json.loads((ROOT / "src" / "sim" / "characters" / f"{char_id}.json").read_text(encoding="utf-8"))
    rects = {f["id"]: f["spriteRect"] for f in data["frames"]}
    width = max(r[0] + r[2] for r in rects.values())
    height = max(r[1] + r[3] for r in rects.values())
    sheet = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    look = LOOKS[variant]
    poses = poses_for(char_id)
    missing = sorted(set(rects) - set(poses))
    if missing:
        raise SystemExit(f"{char_id}: no pose drawn for frames {missing}")
    classes = {}
    for fid, rect in rects.items():
        pose, cls = poses[fid]
        cell = render(pose, look)
        bb = cell.getbbox()
        if bb and (bb[0] == 0 or bb[2] == CELL_W or bb[1] == 0):
            print(f"  WARNING {variant} {fid}: drawing touches the cell edge {bb}")
        sheet.alpha_composite(cell, (rect[0], rect[1]))
        classes[fid] = {"class": cls}
    out = ROOT / "public" / "sprites" / sheet_name
    sheet.save(out, optimize=True)
    return sheet, classes


SHEETS = [
    ("ri-student", "ri-student", "ri-student-row-sheet.png"),
    ("ri-student", "ri-student-girl", "ri-student-girl-row-sheet.png"),
    ("ri-prefect", "ri-prefect", "ri-prefect-row-sheet.png"),
    ("ri-prefect", "ri-prefect-girl", "ri-prefect-girl-row-sheet.png"),
]


def preview(order: list[str]) -> None:
    """Every frame of every sheet, 3x, on a grass-ish background, labelled rows."""
    rows = []
    for char_id, variant, sheet_name in SHEETS:
        data = json.loads((ROOT / "src" / "sim" / "characters" / f"{char_id}.json").read_text(encoding="utf-8"))
        sheet = Image.open(ROOT / "public" / "sprites" / sheet_name)
        frames = [f for f in data["frames"]]
        rows.append((variant, sheet, frames))
    zoom = 2
    cols = max(len(r[2]) for r in rows)
    cw, ch = 96 * zoom, 120 * zoom
    img = Image.new("RGBA", (cols * cw, len(rows) * ch), (70, 120, 70, 255))
    d = ImageDraw.Draw(img)
    for ri, (variant, sheet, frames) in enumerate(rows):
        for ci, f in enumerate(frames):
            x, y, w, h = f["spriteRect"]
            cell = sheet.crop((x, y + 28, x + w, y + 148)).resize((w * zoom, 120 * zoom), Image.Resampling.NEAREST)
            img.alpha_composite(cell, (ci * cw, ri * ch))
            d.text((ci * cw + 3, ri * ch + 2), f["id"], fill=(255, 255, 255, 255))
        d.text((3, ri * ch + ch - 12), variant, fill=(255, 255, 0, 255))
    out = ROOT / "art" / "review" / "ri-uniforms-preview.png"
    img.save(out)
    print("preview:", out.relative_to(ROOT))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--preview", action="store_true")
    args = ap.parse_args()
    manifests: dict[str, dict] = {}
    for char_id, variant, sheet_name in SHEETS:
        _, classes = build(char_id, variant, sheet_name)
        manifests[char_id] = classes
        print("wrote", f"public/sprites/{sheet_name}")
    for char_id, classes in manifests.items():
        path = ROOT / "scripts" / "sprite_manifests" / f"{char_id}.json"
        path.write_text(json.dumps({
            "generator": "scripts/draw_ri_sprites.py",
            "note": "Drawn by code, no source art. Only the measure class per frame is used.",
            "frames": classes,
        }, indent=1) + "\n", encoding="utf-8")
        print("wrote", path.relative_to(ROOT))
    if args.preview:
        preview([s[1] for s in SHEETS])


if __name__ == "__main__":
    main()
