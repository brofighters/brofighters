"""Turn a small arena photo into a game backdrop.

Steps: paint out screenshot UI icons, clean compression noise, upscale with
Lanczos, stretch to the same wide shape as the other arenas (2400x1080), and
sharpen. The game then stretches it again across the full fighting field
(see Renderer.drawBackground), like every other arena.

Usage:
  python scripts/upscale_arena.py <in.png> <out.png> [--erase x,y,r ...]
"""

import argparse

import cv2
import numpy as np

OUT_W, OUT_H = 2400, 1080


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("dst")
    ap.add_argument("--erase", action="append", default=[],
                    help="circle to paint out, as x,y,radius in source pixels")
    args = ap.parse_args()

    img = cv2.imread(args.src, cv2.IMREAD_COLOR)
    if img is None:
        raise SystemExit(f"cannot read {args.src}")

    if args.erase:
        mask = np.zeros(img.shape[:2], np.uint8)
        for spec in args.erase:
            x, y, r = (int(v) for v in spec.split(","))
            cv2.circle(mask, (x, y), r, 255, -1)
        img = cv2.inpaint(img, mask, 7, cv2.INPAINT_TELEA)

    # Light clean-up of web-compression blocks before enlarging them.
    img = cv2.fastNlMeansDenoisingColored(img, None, 3, 3, 7, 21)

    # Enlarge in two steps (smoother than one big jump), then stretch.
    h, w = img.shape[:2]
    img = cv2.resize(img, (w * 2, h * 2), interpolation=cv2.INTER_LANCZOS4)
    img = cv2.resize(img, (OUT_W, OUT_H), interpolation=cv2.INTER_LANCZOS4)

    # Unsharp mask to win back some edge crispness.
    blur = cv2.GaussianBlur(img, (0, 0), 2.0)
    img = cv2.addWeighted(img, 1.6, blur, -0.6, 0)

    cv2.imwrite(args.dst, img, [cv2.IMWRITE_PNG_COMPRESSION, 9])
    print(f"wrote {args.dst} ({OUT_W}x{OUT_H})")


if __name__ == "__main__":
    main()
