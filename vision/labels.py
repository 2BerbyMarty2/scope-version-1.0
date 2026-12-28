"""Moves labelled boxes the way a pipeline step moves the picture.

Boxes are followed as four-cornered shapes and only turned back into upright boxes at the end, so two
rotations in a row do not make a box grow twice. Coordinates are pixel edges: a box over a whole
W x H picture runs from (0, 0) to (W, H).
"""

import numpy as np


class LabelTracker:
    """Follows boxes, given as (x, y, width, height) fractions of the picture, through steps."""

    def __init__(self, boxes, width, height):
        self.width, self.height = width, height
        self.clipped = [False] * len(boxes)
        self.shapes = []
        for x, y, w, h in boxes:
            corners = [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]
            self.shapes.append(_clip([(cx * width, cy * height) for cx, cy in corners], width, height))

    def follow(self, before, step, after):
        """Apply one step. `before` and `after` are the picture on either side of it."""
        matrix = step_matrix(before, step, after)
        self.width, self.height = after.width, after.height
        if matrix is None:
            return
        for index, shape in enumerate(self.shapes):
            if not shape:
                continue
            moved = [tuple(matrix @ (x, y, 1)) for x, y in shape]
            self.shapes[index] = _clip(moved, self.width, self.height)
            if _area(self.shapes[index]) < _area(moved) * 0.999:
                self.clipped[index] = True

    def boxes(self):
        """The upright box around each shape, in order. None when less than a pixel of it is left."""
        result = []
        for shape, clipped in zip(self.shapes, self.clipped):
            xs, ys = [x for x, _ in shape], [y for _, y in shape]
            # A hair of float error must not drop a box that is exactly one pixel wide.
            if not shape or max(xs) - min(xs) < 1 - 1e-6 or max(ys) - min(ys) < 1 - 1e-6:
                result.append(None)
                continue
            result.append({
                "x": min(xs) / self.width,
                "y": min(ys) / self.height,
                "width": (max(xs) - min(xs)) / self.width,
                "height": (max(ys) - min(ys)) / self.height,
                "clipped": clipped,
            })
        return result


def step_matrix(before, step, after):
    """The 2 x 3 matrix that takes a point before the step to where it is after, or None if it stays."""
    name, args, settings = before._parse_step(step)
    name = name.lower().strip()
    w, h = before.width, before.height
    if args and name in _MOVES:
        raise ValueError(f"Name the settings of '{name}' so labels can follow it.")
    if name in _MOVES:
        return np.array(_MOVES[name](before, w, h, after, **settings), dtype=float)
    if (after.width, after.height) != (w, h):
        raise ValueError(f"Labels cannot follow '{name}'.")
    return None


def _resize(before, w, h, after, **_):
    return [[after.width / w, 0, 0], [0, after.height / h, 0]]


def _letterbox(before, w, h, after, canvas_size, center=True, **_):
    _, new_width, new_height, left, top = before.letterbox_layout(canvas_size, center=center)
    return [[new_width / w, 0, left], [0, new_height / h, top]]


def _crop(before, w, h, after, x1, y1, **_):
    return [[1, 0, -max(0, min(int(x1), w))], [0, 1, -max(0, min(int(y1), h))]]


def _pad(before, w, h, after, top, left, **_):
    return [[1, 0, int(left)], [0, 1, int(top)]]


def _rotate90(before, w, h, after, k=1):
    return [
        [[1, 0, 0], [0, 1, 0]],
        [[0, 1, 0], [-1, 0, w]],
        [[-1, 0, w], [0, -1, h]],
        [[0, -1, h], [1, 0, 0]],
    ][int(k) % 4]


def _rotate(before, w, h, after, angle, center=None, scale=1.0, expand=True, **_):
    matrix, _size = before.rotation_layout(angle, center=center, scale=scale, expand=expand)
    # OpenCV puts pixel 0's middle on 0. Here its edge is on 0, half a pixel earlier.
    matrix[:, 2] += 0.5 - matrix[:, :2] @ (0.5, 0.5)
    return matrix


_MOVES = {
    "resize": _resize,
    "letterbox": _letterbox,
    "crop": _crop,
    "pad": _pad,
    "flip_horizontal": lambda before, w, h, after: [[-1, 0, w], [0, 1, 0]],
    "flip_vertical": lambda before, w, h, after: [[1, 0, 0], [0, -1, h]],
    "rotate90": _rotate90,
    "rotate": _rotate,
}


def _clip(shape, width, height):
    """The part of a convex shape inside the picture, cutting along one side at a time."""
    for axis, limit, sign in ((0, 0, 1), (0, width, -1), (1, 0, 1), (1, height, -1)):
        kept = []
        for start, end in zip(shape, shape[1:] + shape[:1]):
            a, b = sign * (start[axis] - limit), sign * (end[axis] - limit)
            if a >= 0:
                kept.append(start)
            if (a > 0 > b) or (a < 0 < b):
                t = a / (a - b)
                cut = [start[0] + t * (end[0] - start[0]), start[1] + t * (end[1] - start[1])]
                cut[axis] = limit
                kept.append(tuple(cut))
        shape = kept
    return shape


def _area(shape):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(shape, shape[1:] + shape[:1]))) / 2
