"""Generates visually distinct synthetic images with exact ground-truth boxes for S.C.O.P.E. sample projects.

Usage:
  python sample_images.py <theme: tea|disease|pcb> <output_dir> <count> <seed> [--subfolders] [--write-yolo]

Prints a JSON array of {relPath, boxes: [{class, x, y, width, height}]} entries.
"""

from __future__ import annotations

import json
import math
import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

WIDTH, HEIGHT = 480, 360


def overlaps(box: tuple[int, int, int, int], others: list[tuple[int, int, int, int]], pad: int = 8) -> bool:
    return any(
        box[0] < o[2] + pad and box[2] + pad > o[0] and box[1] < o[3] + pad and box[3] + pad > o[1]
        for o in others
    )


def noisy_background(rng: random.Random, base_rgb: tuple[int, int, int], spread: int = 16, blend: float = 0.22) -> Image.Image:
    raw = rng.randbytes((WIDTH // 4) * (HEIGHT // 4) * 3)
    noise = Image.frombytes("RGB", (WIDTH // 4, HEIGHT // 4), raw)
    flat_rgb = tuple(max(0, min(255, c + rng.randint(-spread, spread))) for c in base_rgb)
    flat = Image.new("RGB", noise.size, flat_rgb)
    return Image.blend(flat, noise, blend).resize((WIDTH, HEIGHT), Image.Resampling.BICUBIC)


def draw_tea(rng: random.Random, empty: bool) -> tuple[Image.Image, list[tuple[str, tuple[int, int, int, int]]]]:
    img = noisy_background(rng, (56, 74, 48), spread=14, blend=0.26)
    draw = ImageDraw.Draw(img)
    # Subtle background foliage lines
    for _ in range(6):
        x1, y1 = rng.randint(0, WIDTH), rng.randint(0, HEIGHT)
        x2, y2 = x1 + rng.randint(-120, 120), y1 + rng.randint(-90, 90)
        draw.line((x1, y1, x2, y2), fill=(42, 58, 36), width=rng.randint(2, 5))

    items: list[tuple[str, tuple[int, int, int, int]]] = []
    if empty:
        return img.filter(ImageFilter.GaussianBlur(0.6)), items

    for _ in range(rng.randint(2, 5)):
        kind = rng.choices(["healthy_leaf", "blight_spot", "insect_bite"], weights=[5, 3, 2])[0]
        w = rng.randint(58, 120) if kind == "healthy_leaf" else rng.randint(36, 74)
        h = rng.randint(36, 72) if kind == "healthy_leaf" else rng.randint(32, 66)
        x = rng.randint(12, WIDTH - w - 12)
        y = rng.randint(12, HEIGHT - h - 12)
        box = (x, y, x + w, y + h)
        if overlaps(box, [b for _, b in items]):
            continue

        cx, cy = x + w // 2, y + h // 2
        if kind == "healthy_leaf":
            leaf_col = (rng.randint(55, 92), rng.randint(135, 185), rng.randint(48, 84))
            draw.ellipse((x, y, x + w - 1, y + h - 1), fill=leaf_col, outline=(36, 95, 38), width=2)
            draw.line((x + 6, cy, x + w - 6, cy), fill=(115, 200, 95), width=2)
        elif kind == "blight_spot":
            leaf_col = (rng.randint(70, 100), rng.randint(125, 155), rng.randint(50, 72))
            draw.ellipse((x, y, x + w - 1, y + h - 1), fill=leaf_col)
            spot_col = (rng.randint(125, 165), rng.randint(72, 102), rng.randint(38, 56))
            pad_x, pad_y = w // 5, h // 5
            draw.ellipse((x + pad_x, y + pad_y, x + w - pad_x, y + h - pad_y), fill=spot_col, outline=(85, 45, 24), width=2)
        else:
            leaf_col = (rng.randint(60, 88), rng.randint(138, 174), rng.randint(50, 78))
            draw.ellipse((x, y, x + w - 1, y + h - 1), fill=leaf_col)
            notch_r = max(8, min(w, h) // 3)
            draw.ellipse((cx - notch_r, y - 3, cx + notch_r, y + notch_r + 6), fill=(48, 62, 42))
        items.append((kind, box))
    return img.filter(ImageFilter.GaussianBlur(0.5)), items


def draw_disease(rng: random.Random, empty: bool) -> tuple[Image.Image, list[tuple[str, tuple[int, int, int, int]]]]:
    img = noisy_background(rng, (62, 118, 54), spread=14, blend=0.2)
    draw = ImageDraw.Draw(img)
    # Leaf veins across the frame
    draw.line((0, HEIGHT // 2, WIDTH, HEIGHT // 2), fill=(88, 148, 74), width=4)
    for vx in range(40, WIDTH, 68):
        draw.line((vx, HEIGHT // 2, vx + 35, 20), fill=(76, 134, 64), width=2)
        draw.line((vx, HEIGHT // 2, vx + 35, HEIGHT - 20), fill=(76, 134, 64), width=2)

    items: list[tuple[str, tuple[int, int, int, int]]] = []
    if empty:
        return img.filter(ImageFilter.GaussianBlur(0.5)), items

    for _ in range(rng.randint(2, 5)):
        kind = rng.choices(["rust", "chlorosis", "healthy"], weights=[4, 4, 2])[0]
        w = rng.randint(40, 88)
        h = rng.randint(36, 78)
        x = rng.randint(10, WIDTH - w - 10)
        y = rng.randint(10, HEIGHT - h - 10)
        box = (x, y, x + w, y + h)
        if overlaps(box, [b for _, b in items]):
            continue
        if kind == "rust":
            draw.ellipse((x, y, x + w - 1, y + h - 1), fill=(176, 92, 34), outline=(120, 52, 18), width=2)
            for _ in range(5):
                px = rng.randint(x + 8, x + w - 10)
                py = rng.randint(y + 8, y + h - 10)
                draw.ellipse((px - 4, py - 4, px + 4, py + 4), fill=(214, 128, 42))
        elif kind == "chlorosis":
            draw.ellipse((x, y, x + w - 1, y + h - 1), fill=(212, 208, 76), outline=(168, 174, 58), width=2)
        else:
            draw.rounded_rectangle((x, y, x + w - 1, y + h - 1), radius=10, fill=(54, 148, 66), outline=(40, 110, 48), width=2)
        items.append((kind, box))
    return img.filter(ImageFilter.GaussianBlur(0.5)), items


def draw_pcb(rng: random.Random, empty: bool) -> tuple[Image.Image, list[tuple[str, tuple[int, int, int, int]]]]:
    img = noisy_background(rng, (22, 68, 48), spread=8, blend=0.14)
    draw = ImageDraw.Draw(img)
    # Copper traces & silkscreen grid
    for gy in range(36, HEIGHT, 54):
        draw.line((12, gy, WIDTH - 12, gy), fill=(34, 96, 68), width=2)
    for gx in range(44, WIDTH, 72):
        draw.line((gx, 12, gx, HEIGHT - 12), fill=(30, 88, 62), width=2)
        draw.ellipse((gx - 4, 24, gx + 4, 32), fill=(185, 165, 92))

    items: list[tuple[str, tuple[int, int, int, int]]] = []
    if empty:
        return img, items

    for _ in range(rng.randint(2, 5)):
        kind = rng.choices(["solder_bridge", "missing_pad", "misaligned_ic"], weights=[4, 3, 3])[0]
        w = rng.randint(46, 92)
        h = rng.randint(36, 70)
        x = rng.randint(14, WIDTH - w - 14)
        y = rng.randint(14, HEIGHT - h - 14)
        box = (x, y, x + w, y + h)
        if overlaps(box, [b for _, b in items]):
            continue
        if kind == "solder_bridge":
            draw.rectangle((x + 4, y + 6, x + w // 2 - 4, y + h - 6), fill=(198, 204, 212))
            draw.rectangle((x + w // 2 + 4, y + 6, x + w - 4, y + h - 6), fill=(198, 204, 212))
            draw.polygon(
                [(x + w // 2 - 6, y + h // 3), (x + w // 2 + 6, y + h // 3 - 4), (x + w // 2 + 6, y + 2 * h // 3 + 4), (x + w // 2 - 6, y + 2 * h // 3)],
                fill=(228, 232, 238),
            )
        elif kind == "missing_pad":
            draw.rectangle((x + 4, y + 4, x + w - 4, y + h - 4), fill=(92, 62, 34), outline=(182, 146, 78), width=2)
            draw.line((x + 10, y + 10, x + w - 10, y + h - 10), fill=(52, 34, 18), width=2)
        else:
            cx, cy = x + w // 2, y + h // 2
            angle = math.radians(rng.choice([-14, -10, 10, 14]))
            hw, hh = w * 0.36, h * 0.34
            pts = []
            for sx, sy in [(-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh)]:
                rx = cx + sx * math.cos(angle) - sy * math.sin(angle)
                ry = cy + sx * math.sin(angle) + sy * math.cos(angle)
                pts.append((rx, ry))
            draw.polygon(pts, fill=(32, 34, 40), outline=(210, 214, 220))
        items.append((kind, box))
    return img, items


DRAWERS = {
    "tea": (draw_tea, ["healthy_leaf", "blight_spot", "insect_bite"]),
    "disease": (draw_disease, ["rust", "chlorosis", "healthy"]),
    "pcb": (draw_pcb, ["solder_bridge", "missing_pad", "misaligned_ic"]),
}


def main() -> None:
    if len(sys.argv) < 5:
        raise SystemExit("Usage: sample_images.py <tea|disease|pcb> <dir> <count> <seed> [--subfolders] [--write-yolo]")
    theme = sys.argv[1]
    out_dir = Path(sys.argv[2])
    count = int(sys.argv[3])
    seed = int(sys.argv[4])
    subfolders = "--subfolders" in sys.argv[5:]
    write_yolo = "--write-yolo" in sys.argv[5:]

    drawer, class_order = DRAWERS[theme]
    class_idx = {name: idx for idx, name in enumerate(class_order)}
    rng = random.Random(seed)
    out_dir.mkdir(parents=True, exist_ok=True)

    results = []
    for i in range(count):
        empty = (i in (count - 2, count - 1)) and count >= 12
        img, items = drawer(rng, empty=empty)
        if subfolders:
            sub = "morning" if i % 2 == 0 else "afternoon"
            rel = f"{sub}/{theme}_{i + 1:03d}.jpg"
        else:
            rel = f"{theme}_{i + 1:03d}.jpg"
        target = out_dir / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        img.save(target, quality=92)

        boxes = [
            {
                "class": label,
                "x": round(x1 / WIDTH, 6),
                "y": round(y1 / HEIGHT, 6),
                "width": round((x2 - x1) / WIDTH, 6),
                "height": round((y2 - y1) / HEIGHT, 6),
            }
            for label, (x1, y1, x2, y2) in items
        ]

        if write_yolo:
            yolo_lines = []
            for b in boxes:
                cx = b["x"] + b["width"] / 2
                cy = b["y"] + b["height"] / 2
                yolo_lines.append(f"{class_idx[b['class']]} {cx:.6f} {cy:.6f} {b['width']:.6f} {b['height']:.6f}")
            (target.with_suffix(".txt")).write_text("\n".join(yolo_lines) + ("\n" if yolo_lines else ""), encoding="utf-8")

        results.append({"relPath": rel, "boxes": boxes})

    if write_yolo:
        (out_dir / "classes.txt").write_text("\n".join(class_order) + "\n", encoding="utf-8")

    print(json.dumps(results))


if __name__ == "__main__":
    main()
