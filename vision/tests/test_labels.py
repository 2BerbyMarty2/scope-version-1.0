import unittest

import numpy as np

from vision import ImageProcessor
from vision.labels import LabelTracker

W, H = 300, 200
# An off-centre box: x 40..100, y 30..80.
BOX = (40 / W, 30 / H, 60 / W, 50 / H)


def follow(steps, boxes=(BOX,), size=(W, H)):
    """Run the steps on a picture with the first box painted white. Gives the picture and the boxes."""
    w, h = size
    x, y, bw, bh = boxes[0]
    pixels = np.zeros((h, w, 3), np.uint8)
    pixels[round(y * h):round((y + bh) * h), round(x * w):round((x + bw) * w)] = 255
    image = ImageProcessor(pixels)
    tracker = LabelTracker(boxes, w, h)
    for step in steps:
        after = image.apply_pipeline([step])
        tracker.follow(image, step, after)
        image = after
    return image, tracker.boxes()


def edges(image, box):
    return [box["x"] * image.width, box["y"] * image.height,
            (box["x"] + box["width"]) * image.width, (box["y"] + box["height"]) * image.height]


class LabelTests(unittest.TestCase):
    def test_boxes_land_on_the_pixels_they_labelled(self):
        turn = {"op": "rotate", "angle": 30}
        cases = {
            "resize": [{"op": "resize", "width": 450, "height": 500}],
            "letterbox tall": [{"op": "letterbox", "canvas_size": [640, 640]}],
            "letterbox wide": [{"op": "letterbox", "canvas_size": [901, 333]}],
            "letterbox corner": [{"op": "letterbox", "canvas_size": [640, 640], "center": False, "color": 0}],
            "crop": [{"op": "crop", "x1": 20, "y1": 10, "x2": 200, "y2": 150}],
            "crop through": [{"op": "crop", "x1": 60, "y1": 50, "x2": 200, "y2": 150}],
            "pad": [{"op": "pad", "top": 5, "bottom": 1, "left": 17, "right": 3}],
            "flip_horizontal": [{"op": "flip_horizontal"}],
            "flip_vertical": [{"op": "flip_vertical"}],
            "rotate90": [{"op": "rotate90"}],
            "rotate180": [{"op": "rotate90", "k": 2}],
            "rotate270": [{"op": "rotate90", "k": 3}],
            "rotate +90": [{"op": "rotate", "angle": 90}],
            "rotate 30": [turn],
            "rotate -17": [{"op": "rotate", "angle": -17}],
            "rotate kept size": [{"op": "rotate", "angle": 12, "expand": False}],
            # Following upright boxes instead of corners would leave this one far too big.
            "rotate there and back": [turn, {"op": "rotate", "angle": -30}],
            "chain": [{"op": "grayscale"}, {"op": "flip_horizontal"}, {"op": "crop", "x1": 100, "y1": 40, "x2": 250, "y2": 190},
                      turn, {"op": "letterbox", "canvas_size": [640, 480], "color": 0}],
        }
        for name, steps in cases.items():
            with self.subTest(name):
                image, [box] = follow(steps)
                gray = image.array if image.array.ndim == 2 else image.array[:, :, 0]
                ys, xs = np.nonzero(gray > 127)
                painted = [xs.min(), ys.min(), xs.max() + 1, ys.max() + 1]
                for found, expected in zip(edges(image, box), painted):
                    # A slanted corner is thinner than half a pixel at its tip, so allow for that.
                    self.assertAlmostEqual(found, expected, delta=3 if "rotate" in name or name == "chain" else 1)

    def test_cut_and_dropped_boxes_are_reported_in_order(self):
        outside, inside = (0.8, 0.8, 0.1, 0.1), (0.3, 0.3, 0.1, 0.1)
        _, boxes = follow([{"op": "crop", "x1": 60, "y1": 0, "x2": 200, "y2": 100}], [BOX, outside, inside])
        self.assertEqual(boxes[1], None)
        self.assertEqual([boxes[0]["clipped"], boxes[2]["clipped"]], [True, False])
        # What a crop cut away does not come back.
        image, [box] = follow([{"op": "crop", "x1": 60, "y1": 0, "x2": 200, "y2": 100},
                               {"op": "pad", "top": 0, "bottom": 0, "left": 60, "right": 0}])
        self.assertAlmostEqual(edges(image, box)[0], 60)
        self.assertTrue(box["clipped"])

    def test_a_turn_or_the_edge_alone_cuts_nothing(self):
        for steps in ([{"op": "rotate", "angle": 33}], [{"op": "letterbox", "canvas_size": [641, 333]}], [{"op": "flip_vertical"}]):
            _, [box] = follow(steps, [(0, 0, 1, 1)])
            self.assertFalse(box["clipped"])

    def test_less_than_a_pixel_is_dropped(self):
        _, boxes = follow([{"op": "crop", "x1": 99, "y1": 0, "x2": 200, "y2": 100}])
        self.assertIsNotNone(boxes[0])
        _, boxes = follow([{"op": "resize", "width": 16, "height": 16}], [(0.5, 0.5, 0.01, 0.5)])
        self.assertEqual(boxes, [None])

    def test_an_unknown_size_change_is_refused(self):
        before, after = ImageProcessor(np.zeros((4, 4), np.uint8)), ImageProcessor(np.zeros((4, 5), np.uint8))
        with self.assertRaises(ValueError):
            LabelTracker([], 4, 4).follow(before, "invert", after)


if __name__ == "__main__":
    unittest.main()
