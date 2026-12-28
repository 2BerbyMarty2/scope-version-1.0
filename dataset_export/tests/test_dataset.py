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
from xml.etree import ElementTree

import numpy as np
from PIL import Image

from dataset_export import dataset, formats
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

    def read_json(self, *parts):
        with open(os.path.join(self.out, *parts), encoding="utf-8") as file:
            return json.load(file)

    def voc(self, name, image):
        stem = os.path.splitext(image["file"])[0]
        return ElementTree.parse(os.path.join(self.out, name, "Annotations", stem + ".xml")).getroot()

    def voc_boxes(self, root):
        return [(entry.findtext("name"), [int(entry.findtext(f"bndbox/{tag}")) for tag in ("xmin", "ymin", "xmax", "ymax")])
                for entry in root.findall("object")]

    def test_coco_and_voc_hold_the_same_pixels_and_split(self):
        odd = 'a<b & "c" \'d\' ]]> \u8449'
        classes = [{"id": "x", "name": odd}, {"id": "y", "name": "stem"}]
        # On 100 x 50 pixels: (10, 10) to (50, 25), and (50, 25) to the far corner.
        self.add("photo.png", boxes=(BOX, [1, 0.5, 0.5, 0.5, 0.5]))
        self.add("empty.jpg", boxes=())
        for index in range(8):
            self.add(f"{index}.png")
        split = {"train": 60, "val": 20, "test": 20}
        members, names = {}, {}
        for layout in formats.WRITERS:
            result = dataset.export(self.request(format=layout, classes=classes, split=split))
            self.assertEqual(result["status"], "ok", result)
            names[layout] = result["value"]["name"]
            manifest = self.manifest(names[layout])
            self.assertEqual(manifest["format"], layout)
            members[layout] = {image["source"]["name"]: image["split"] for image in manifest["images"]}
        self.assertEqual(members["yolo-detect"], members["coco-detect"])
        self.assertEqual(members["yolo-detect"], members["voc-detect"])

        name = names["coco-detect"]
        annotations, ids, image_ids = {}, [], []
        for part in split:
            content = self.read_json(name, "annotations", f"instances_{part}.json")
            self.assertEqual(content["categories"], [{"id": 1, "name": odd}, {"id": 2, "name": "stem"}])
            self.assertEqual(sorted(entry["file_name"] for entry in content["images"]),
                             sorted(os.listdir(os.path.join(self.out, name, "images", part))))
            ids += [entry["id"] for entry in content["annotations"]]
            image_ids += [entry["id"] for entry in content["images"]]
            for entry in content["images"]:
                self.assertEqual((entry["width"], entry["height"]), (100, 50))
                annotations[entry["file_name"][7:]] = [
                    (one["category_id"], one["bbox"], one["area"], one["iscrowd"])
                    for one in content["annotations"] if one["image_id"] == entry["id"]]
        self.assertEqual(sorted(image_ids), list(range(1, 11)))
        self.assertEqual(sorted(ids), list(range(1, 11)))
        self.assertEqual(annotations["photo.png"], [(1, [10, 10, 40, 15], 600, 0), (2, [50, 25, 50, 25], 1250, 0)])
        self.assertEqual(annotations["empty.jpg"], [])

        name = names["voc-detect"]
        images = {image["source"]["name"]: image for image in self.manifest(name)["images"]}
        root = self.voc(name, images["photo.png"])
        self.assertEqual(root.findtext("filename"), images["photo.png"]["file"])
        self.assertEqual([root.findtext(f"size/{tag}") for tag in ("width", "height", "depth")], ["100", "50", "3"])
        self.assertEqual(self.voc_boxes(root), [(odd, [10, 10, 50, 25]), ("stem", [50, 25, 100, 50])])
        self.assertEqual({entry.findtext("difficult") for entry in root.findall("object")}, {"0"})
        self.assertEqual(self.voc(name, images["empty.jpg"]).findall("object"), [])
        for part in split:
            with open(os.path.join(self.out, name, "ImageSets", "Main", f"{part}.txt"), encoding="utf-8") as file:
                self.assertEqual(sorted(file.read().splitlines()), sorted(
                    os.path.splitext(image["file"])[0] for image in images.values() if image["split"] == part))
        self.assertEqual(sorted(os.listdir(os.path.join(self.out, name, "JPEGImages"))),
                         sorted(image["file"] for image in images.values()))

    def test_every_format_is_read_back(self):
        self.add("a.png")
        self.add("b.png")
        # Each one damages a finished label file before the folder is read back.
        damage = {
            "yolo-detect": lambda writer: os.remove(writer.path("labels", "train", os.listdir(writer.path("labels", "train"))[0])),
            "coco-detect": lambda writer: formats._write(writer.path("annotations", "instances_val.json"), json.dumps(
                {"images": [], "annotations": [], "categories": writer.categories})),
            "voc-detect": lambda writer: formats._write(
                writer.path("Annotations", os.listdir(writer.path("Annotations"))[0]), "<annotation>"),
        }
        for layout, break_it in damage.items():
            with self.subTest(layout):
                writer = formats.WRITERS[layout]
                finish = writer.finish

                def finish_then_break(self, finish=finish, break_it=break_it):
                    finish(self)
                    break_it(self)

                with mock.patch.object(writer, "finish", finish_then_break):
                    self.assertEqual(dataset.export(self.request(format=layout))["status"], "error")
                self.assertEqual(os.listdir(self.out), [])
                self.items[0]["boxes"] = [[0, 0.5, 0.5, -0.1, 0.1]]
                if layout != "voc-detect":  # VOC rounds a box up to one pixel.
                    self.assertEqual(dataset.export(self.request(format=layout))["status"], "error")
                    self.assertEqual(os.listdir(self.out), [])
                self.items[0]["boxes"] = [list(BOX)]

    def test_formats_that_cannot_be_written(self):
        self.add("a.png")
        self.add("b.png")
        self.assertEqual(dataset.export(self.request(format="tfrecord"))["status"], "error")
        bad = [{"id": "x", "name": "bad\x0bname"}]
        self.assertEqual(dataset.export(self.request(format="voc-detect", classes=bad))["status"], "error")
        self.assertEqual(os.listdir(self.out), [])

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
        for number, layout in ((signal.SIGTERM, "yolo-detect"), (signal.SIGINT, "coco-detect"), (signal.SIGTERM, "voc-detect")):
            with self.subTest(layout):
                process = subprocess.Popen([sys.executable, "-m", "dataset_export", "export"], cwd=ROOT, text=True,
                                           stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                process.stdin.write(json.dumps(self.request(steps=steps, format=layout)))
                process.stdin.close()
                limit = time.monotonic() + 20
                while not os.listdir(self.out) and time.monotonic() < limit:
                    time.sleep(0.01)
                self.assertTrue(os.listdir(self.out)[0].startswith(".scope-export-"))
                process.send_signal(number)
                process.wait(20)
                self.assertEqual(os.listdir(self.out), [])


    def test_a_stop_is_ignored_once_publishing_starts(self):
        def stop(*_):
            raise AssertionError("cancelled")

        def plain(*_):
            pass

        stop.cancels = True
        for handler, ignored in ((stop, True), (plain, False)):
            earlier = signal.signal(signal.SIGTERM, handler)
            self.addCleanup(signal.signal, signal.SIGTERM, earlier)
            dataset._ignore_cancelling()
            self.assertEqual(signal.getsignal(signal.SIGTERM) == signal.SIG_IGN, ignored)


if __name__ == "__main__":
    unittest.main()
