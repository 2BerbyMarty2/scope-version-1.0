import hashlib
import json
import os
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

import numpy as np
from PIL import Image

from dataset_export import dataset
from file_manager import project_images

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BOX = [0, 0.10, 0.20, 0.40, 0.30]


class DatasetTests(unittest.TestCase):
    def setUp(self):
        holder = tempfile.TemporaryDirectory()
        self.addCleanup(holder.cleanup)
        base = os.path.realpath(holder.name)
        self.a, self.b, self.out = (os.path.join(base, name) for name in ("a", "b", "out"))
        for folder in (self.a, self.b, self.out):
            os.mkdir(folder)
        self.items = []

    def add(self, name, boxes=(BOX,), source=0, color=None, **options):
        path = os.path.join((self.a, self.b)[source], name)
        seed = len(self.items) if color is None else color
        pixels = np.random.default_rng(seed).integers(0, 255, (50, 100, 3), np.uint8)
        Image.fromarray(pixels).save(path, **options)
        with open(path, "rb") as file:
            fingerprint = hashlib.sha256(file.read()).hexdigest()
        info = project_images.run("inspect", os.path.dirname(path), "read", name)["value"]
        self.items.append({"source": source, "name": name, "fingerprint": fingerprint,
                           "revision": info["sourceRevision"], "boxes": [list(box) for box in boxes]})
        return path

    def request(self, **changes):
        return {
            "sources": [self.a, self.b], "destination": self.out, "items": self.items,
            "project": {"id": "p", "name": "Leaf Disease!"},
            "classes": [{"id": "x", "name": 'leaf: "big" #1'}, {"id": "y", "name": "stem"}],
            "annotationRevision": 7, "recipe": None, "steps": [], "split": {"train": 50, "val": 50, "test": 0},
            "seed": 1, "keepFrames": False, "skipProblems": False, **changes,
        }

    def manifest(self, name):
        with open(os.path.join(self.out, name, "manifest.json"), encoding="utf-8") as file:
            return json.load(file)

    def label(self, name, image):
        path = os.path.join(self.out, name, "labels", image["split"], os.path.splitext(image["file"])[0] + ".txt")
        with open(path, encoding="utf-8") as file:
            return file.read()

    def test_a_complete_dataset(self):
        import yaml

        first = self.add("photo.png")
        self.add("photo.png", source=1)
        self.add("empty.jpg", boxes=())
        self.add("two.webp", boxes=(BOX, [1, 0.5, 0.5, 0.5, 0.5]), lossless=True)
        result = dataset.export(self.request())
        self.assertEqual(result["status"], "ok", result)
        self.assertEqual(result["value"]["name"], "leaf-disease-v1")
        images = self.manifest("leaf-disease-v1")["images"]
        self.assertEqual(len({image["file"] for image in images}), 4)
        self.assertEqual({k: v["images"] for k, v in result["value"]["counts"].items()}, {"train": 2, "val": 2})
        # The example in docs/plans/05-datasets.md.
        self.assertEqual(self.label("leaf-disease-v1", images[0]), "0 0.300000 0.350000 0.400000 0.300000\n")
        self.assertEqual(self.label("leaf-disease-v1", images[2]), "")
        with open(first, "rb") as source, open(os.path.join(self.out, "leaf-disease-v1", "images", images[0]["split"], images[0]["file"]), "rb") as copy:
            self.assertEqual(source.read(), copy.read())
        with open(os.path.join(self.out, "leaf-disease-v1", "data.yaml"), encoding="utf-8") as file:
            self.assertEqual(yaml.safe_load(file), {"train": "images/train", "val": "images/val",
                                                    "names": {0: 'leaf: "big" #1', 1: "stem"}})
        self.assertNotIn(self.a, json.dumps(self.manifest("leaf-disease-v1")))

        # Later edits make a new version, and the old one stays as it was.
        self.items[0]["boxes"] = []
        self.assertEqual(dataset.export(self.request())["value"]["name"], "leaf-disease-v2")
        self.assertTrue(self.label("leaf-disease-v1", images[0]))
        self.assertEqual(sorted(os.listdir(self.out)), ["leaf-disease-v1", "leaf-disease-v2"])

    def test_the_split_repeats_and_keeps_copies_together(self):
        items = [{"source": 0, "name": f"clip{i // 10}_{i:03}.png", "fingerprint": str(i % 90)} for i in range(100)]
        percent = {"train": 70, "val": 20, "test": 10}
        split = dataset.assign(items, percent, 5)
        self.assertEqual(split, dataset.assign(items, percent, 5))
        self.assertNotEqual(split, dataset.assign(items, percent, 6))
        self.assertEqual([split.count(name) for name in dataset.SPLITS], [70, 20, 10])
        self.assertEqual(split[:10], split[90:])
        frames = dataset.assign(items, percent, 5, keep_frames=True)
        for clip in range(10):
            self.assertEqual(len(set(frames[clip * 10:clip * 10 + 10])), 1)
        self.assertEqual(set(frames), set(dataset.SPLITS))
        # A small share still gets an image, and one image can't fill two splits.
        self.assertEqual(set(dataset.assign(items[:3], {"train": 98, "val": 1, "test": 1}, 0)), set(dataset.SPLITS))
        self.assertIsNone(dataset.assign(items[:1], percent, 0))

    def test_check_and_problem_images(self):
        self.add("good.png")
        self.add("good2.png")
        gone, changed, touched = self.add("gone.png"), self.add("changed.png"), self.add("touched.png")
        self.add("broken.png")
        os.remove(gone)
        Image.new("RGB", (5, 5)).save(changed)
        os.utime(touched, (1, 1))
        broken = os.path.join(self.a, "broken.png")
        with open(broken, "wb") as file:
            file.write(b"not an image")
        Image.new("RGB", (5, 5)).save(os.path.join(self.b, "new.png"))
        result = dataset.check(self.request())["value"]
        self.assertEqual(result, {"states": ["ok", "ok", "missing", "changed", "ok", "unreadable"], "unreviewed": 1})
        refused = dataset.export(self.request())
        self.assertEqual(refused["status"], "conflict")
        self.assertIn("gone.png (missing)", refused["message"])
        self.assertEqual(os.listdir(self.out), [])
        done = dataset.export(self.request(skipProblems=True))["value"]
        self.assertEqual(done["leftOut"], 3)

    def test_recipes_and_sideways_photos(self):
        exif = Image.Exif()
        exif[274] = 6
        self.add("sideways.jpg", exif=exif)
        self.add("plain.png", boxes=(BOX, [1, 0.9, 0.9, 0.1, 0.1]))
        name = dataset.export(self.request())["value"]["name"]
        sideways = self.manifest(name)["images"][0]
        self.assertEqual((sideways["width"], sideways["height"], sideways["file"][-4:]), (50, 100, ".png"))

        # The flip moves the box; the crop then cuts it and loses the other one.
        steps = [{"op": "flip_horizontal"}, {"op": "crop", "x1": 60, "y1": 0, "x2": 100, "y2": 50}]
        self.items = self.items[1:]
        self.add("other.png", color=9)
        done = dataset.export(self.request(steps=steps, recipe={"name": "Crop", "revision": 3}))["value"]
        image = self.manifest(done["name"])["images"][0]
        self.assertEqual(self.label(done["name"], image), "0 0.375000 0.350000 0.750000 0.300000\n")
        self.assertEqual((done["cutBoxes"], done["droppedBoxes"]), (2, 1))
        failed = dataset.export(self.request(steps=[*steps, {"op": "crop", "x1": 90, "y1": 0, "x2": 99, "y2": 9}]))
        self.assertEqual((failed["status"], failed["step"]), ("error", 2))
        self.assertEqual(len(os.listdir(self.out)), 2)

    def test_a_failure_leaves_nothing_behind(self):
        self.add("a.png")
        self.add("b.png")
        with mock.patch.object(dataset, "_publish", side_effect=OSError(28, "No space left on device")):
            with self.assertRaises(OSError):
                dataset.export(self.request())
        self.items[0]["boxes"] = [[0, 0.5, 0.5, 1e-9, 0.1]]
        self.assertEqual(dataset.export(self.request())["status"], "error")
        self.assertEqual(os.listdir(self.out), [])

    @unittest.skipIf(os.name == "nt", "Windows has no SIGTERM to handle")
    def test_cancelling_removes_the_unfinished_folder(self):
        for index in range(60):
            self.add(f"{index}.png")
        steps = [{"op": "resize", "width": 3000, "height": 3000}]
        process = subprocess.Popen([sys.executable, "-m", "dataset_export", "export"], cwd=ROOT, text=True,
                                   stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        process.stdin.write(json.dumps(self.request(steps=steps)))
        process.stdin.close()
        limit = time.monotonic() + 20
        while not os.listdir(self.out) and time.monotonic() < limit:
            time.sleep(0.01)
        self.assertTrue(os.listdir(self.out)[0].startswith(".scope-export-"))
        process.send_signal(signal.SIGTERM)
        process.wait(20)
        self.assertEqual(os.listdir(self.out), [])


if __name__ == "__main__":
    unittest.main()
