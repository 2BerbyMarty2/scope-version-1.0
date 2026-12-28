import glob
import hashlib
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

from vision import project_predict
from vision.project_predict import MAX_BOXES, predict, to_boxes

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WEIGHTS = sorted(glob.glob(os.path.join(ROOT, "models", "leaf-detection-v1", "*.pt")))
HAS_PILLOW = importlib.util.find_spec("PIL") is not None
CAN_RUN = bool(WEIGHTS) and HAS_PILLOW and importlib.util.find_spec("ultralytics") is not None


class BoxTests(unittest.TestCase):
    def test_pixels_become_fractions(self):
        boxes = to_boxes([[25, 50, 75, 100]], [0.5], [2.0], 100, 200)
        self.assertEqual(boxes, [{"classIndex": 2, "confidence": 0.5, "x": 0.25, "y": 0.25, "width": 0.5, "height": 0.25}])

    def test_boxes_are_cut_to_the_image(self):
        [box] = to_boxes([[-5, -5, 120, 90]], [1.0000001], [0], 100, 100)
        self.assertEqual((box["x"], box["y"], box["width"], box["height"]), (0, 0, 1, 0.9))
        self.assertEqual(box["confidence"], 1)

    def test_degenerate_boxes_are_dropped(self):
        corners = [[10, 10, 10, 20], [30, 10, 20, 20], [110, 0, 130, 10], [0, float("nan"), 5, 5]]
        self.assertEqual(to_boxes(corners, [0.9] * 4, [0] * 4, 100, 100), [])

    def test_boxes_never_leave_the_image(self):
        for size in (3, 7, 333, 641, 1023, 4032):
            for step in range(size):
                for box in to_boxes([[step + 0.1, step + 0.7, size, size + 1]], [0.5], [0], size, size):
                    self.assertLessEqual(box["x"] + box["width"], 1.0)
                    self.assertLessEqual(box["y"] + box["height"], 1.0)
                    self.assertGreater(box["width"], 0)
                    self.assertGreater(box["height"], 0)

    def test_highest_confidence_first_and_capped(self):
        count = MAX_BOXES + 5
        boxes = to_boxes([[0, 0, 1, 1]] * count, [i / count for i in range(count)], [0] * count, 10, 10)
        self.assertEqual(len(boxes), MAX_BOXES)
        self.assertEqual(boxes[0]["confidence"], (count - 1) / count)
        self.assertEqual([b["confidence"] for b in boxes], sorted((b["confidence"] for b in boxes), reverse=True))


@unittest.skipUnless(HAS_PILLOW, "Pillow is not installed")
class PredictTests(unittest.TestCase):
    def setUp(self):
        from PIL import Image

        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.folder = os.path.realpath(temporary.name)
        self.image = os.path.join(self.folder, "blank.jpg")
        exif = Image.Exif()
        exif[274] = 6  # stored sideways: upright it is 240 x 320
        Image.new("RGB", (320, 240), "white").save(self.image, exif=exif)
        with open(self.image, "rb") as file:
            self.source = file.read()
        self.fingerprint = hashlib.sha256(self.source).hexdigest()

    def fake_weights(self):
        path = os.path.join(self.folder, "broken.pt")
        with open(path, "wb") as file:
            file.write(b"not a model")
        return path

    def test_wrong_fingerprint_is_a_conflict(self):
        result = predict(self.folder, "blank.jpg", "0" * 64, "leaf", self.fake_weights())
        self.assertEqual(result["status"], "conflict")

    def test_missing_weights(self):
        result = predict(self.folder, "blank.jpg", self.fingerprint, "leaf", os.path.join(self.folder, "none.pt"))
        self.assertEqual(result["status"], "missing")

    def test_missing_package_is_named(self):
        with mock.patch.dict(sys.modules, {"ultralytics": None}):
            result = predict(self.folder, "blank.jpg", self.fingerprint, "leaf", self.fake_weights())
        self.assertEqual(result["status"], "error")
        self.assertIn("ultralytics", result["message"])

    @unittest.skipUnless(CAN_RUN, "Ultralytics or the leaf model is not available")
    def test_damaged_weights(self):
        result = predict(self.folder, "blank.jpg", self.fingerprint, "leaf", self.fake_weights())
        self.assertEqual(result["status"], "error")
        self.assertIn("could not be loaded", result["message"])

    @unittest.skipUnless(CAN_RUN, "Ultralytics or the leaf model is not available")
    def test_other_tasks_are_refused(self):
        model = mock.Mock(task="classify")
        with self.assertRaisesRegex(project_predict.Refused, "object detection"):
            project_predict._load(lambda weights: model, WEIGHTS[0])

    def test_accelerator_failure_falls_back_to_the_processor(self):
        def load(weights):
            def run(image, device, **settings):
                if device != "cpu":
                    raise RuntimeError("unsupported on this device")
                return ["result"]
            return mock.Mock(task="detect", predict=run)

        torch = mock.Mock()
        torch.backends.mps.is_available.return_value = True
        _, result, device = project_predict._infer(torch, load, "weights.pt", None)
        self.assertEqual((result, device), ("result", "cpu"))

    @unittest.skipUnless(CAN_RUN, "Ultralytics or the leaf model is not available")
    def test_real_run_from_the_command_line(self):
        done = subprocess.run(
            [sys.executable, "-m", "vision.project_predict", self.folder, "blank.jpg", self.fingerprint,
             "leaf-detection-v1", WEIGHTS[0]],
            cwd=ROOT, capture_output=True, text=True, timeout=180, check=True,
        )
        lines = done.stdout.splitlines()
        self.assertEqual(len(lines), 1, done.stdout)
        result = json.loads(lines[0])
        self.assertEqual(result["status"], "ok", result)
        value = result["value"]
        self.assertEqual(
            set(value), {"modelId", "revision", "device", "ms", "width", "height", "classes", "boxes"})
        self.assertEqual((value["width"], value["height"]), (240, 320))
        self.assertIn(value["device"], ("cpu", "mps", "cuda"))
        self.assertGreaterEqual(value["ms"], 0)
        with open(WEIGHTS[0], "rb") as file:
            self.assertEqual(value["revision"], hashlib.sha256(file.read()).hexdigest()[:12])
        self.assertTrue(value["classes"])
        self.assertIsInstance(value["boxes"], list)
        with open(self.image, "rb") as file:
            self.assertEqual(file.read(), self.source)
        self.assertEqual(sorted(os.listdir(self.folder)), ["blank.jpg"])


class SixteenBitTests(unittest.TestCase):
    def test_sixteen_bit_grayscale_keeps_its_shades(self):
        from PIL import Image

        from vision.project_predict import _to_rgb

        source = Image.new("I;16", (3, 1))
        for x, value in enumerate((0, 32768, 65535)):
            source.putpixel((x, 0), value)
        self.assertEqual([_to_rgb(source).getpixel((x, 0))[0] for x in range(3)], [0, 128, 255])


if __name__ == "__main__":
    unittest.main()
