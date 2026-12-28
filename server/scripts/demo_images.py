"""Draws the demo pictures: simple colored shapes on a noisy background, so a small model learns them quickly.

Usage: python demo_images.py FOLDER COUNT SEED

Prints one JSON object per picture: its file name and the box of every shape, as fractions of the picture.
The same seed always draws the same pictures. The last picture of every 25 has no shapes.
"""
import json
import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

SIZE = 320
COLORS = {"circle": (214, 69, 65), "square": (52, 120, 205), "triangle": (235, 176, 52)}


def overlaps(box, others):
    return any(box[0] < o[2] + 6 and o[0] < box[2] + 6 and box[1] < o[3] + 6 and o[1] < box[3] + 6 for o in others)


def draw_picture(rng, empty):
    base = rng.randint(70, 180)
    noise = Image.frombytes("RGB", (SIZE // 4, SIZE // 4), rng.randbytes((SIZE // 4) ** 2 * 3))
    flat = Image.new("RGB", noise.size, tuple(base + rng.randint(-15, 15) for _ in range(3)))
    picture = Image.blend(flat, noise, 0.25).resize((SIZE, SIZE), Image.Resampling.BICUBIC)
    draw = ImageDraw.Draw(picture)
    boxes = []
    for _ in range(0 if empty else rng.randint(1, 5)):
        side = rng.randint(36, 90)
        x, y = rng.randint(4, SIZE - side - 4), rng.randint(4, SIZE - side - 4)
        # `corners` are the first and last pixels drawn; the box ends one past the last.
        corners, box = (x, y, x + side - 1, y + side - 1), (x, y, x + side, y + side)
        if overlaps(box, [entry[1] for entry in boxes]):
            continue
        name = rng.choice(list(COLORS))
        color = tuple(max(0, min(255, c + rng.randint(-20, 20))) for c in COLORS[name])
        if name == "circle":
            draw.ellipse(corners, fill=color)
        elif name == "square":
            draw.rectangle(corners, fill=color)
        else:
            draw.polygon([(x + side // 2, y), (x + side - 1, y + side - 1), (x, y + side - 1)], fill=color)
        boxes.append((name, box))
    return picture.filter(ImageFilter.GaussianBlur(0.6)), boxes


def main():
    folder, count, seed = Path(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3])
    rng = random.Random(seed)
    result = []
    for index in range(count):
        picture, boxes = draw_picture(rng, empty=index % 25 == 24)
        # Letters at the end: names that differ only in a last number can count as frames of one video.
        name = f"shapes-{index:03d}-{'abc'[index % 3]}.jpg"
        picture.save(folder / name, quality=92)
        result.append({"name": name, "boxes": [
            {"class": label, "x": x1 / SIZE, "y": y1 / SIZE, "width": (x2 - x1) / SIZE, "height": (y2 - y1) / SIZE}
            for label, (x1, y1, x2, y2) in boxes
        ]})
    print(json.dumps(result))


if __name__ == "__main__":
    main()
