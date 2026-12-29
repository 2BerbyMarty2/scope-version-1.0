import hashlib
import json
import os
import tempfile
import unittest
import zipfile

from PIL import Image

from dataset_export.delivery import delivery_export, delivery_preview


def _write_image(path, size=(100, 80), color=(40, 120, 60)):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.new("RGB", size, color).save(path)
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


class DeliveryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = os.path.realpath(self.tmp.name)
        self.src = os.path.join(self.root, "photos")
        self.dest = os.path.join(self.root, "out")
        os.makedirs(self.src)
        os.makedirs(self.dest)

    def tearDown(self):
        self.tmp.cleanup()

    def test_paired_delivery_folder_and_zip_match_with_empty_label_and_classes(self):
        fp1 = _write_image(os.path.join(self.src, "a.png"), (100, 80), (10, 100, 20))
        fp2 = _write_image(os.path.join(self.src, "b.jpg"), (120, 90), (20, 110, 30))
        _write_image(os.path.join(self.src, "unreviewed.png"), (50, 50), (0, 0, 0))

        classes = [{"id": "c1", "name": "Leaf", "color": "#00805a"}, {"id": "c2", "name": "Spot", "color": "#d97706"}]
        items = [
            {"source": 0, "name": "a.png", "fingerprint": fp1, "revision": "r1", "boxes": [[0, 0.1, 0.2, 0.4, 0.5]]},
            {"source": 0, "name": "b.jpg", "fingerprint": fp2, "revision": "r2", "boxes": []},
        ]
        preview = delivery_preview({
            "sources": [self.src],
            "sourceIds": ["dir-1"],
            "content": "both",
            "items": items,
            "classes": classes,
            "steps": [],
            "folderName": "tea-leaves",
            "layout": "flat",
            "pattern": "leaf_{index:04}",
            "startIndex": 1,
            "padding": 4,
        })
        self.assertEqual(preview["status"], "ok")
        val = preview["value"]
        self.assertTrue(val["valid"])
        self.assertEqual(val["includedCount"], 2)
        self.assertEqual(val["labeledCount"], 1)
        self.assertEqual(val["emptyCount"], 1)
        self.assertEqual(val["unreviewedCount"], 1)
        self.assertEqual([e["outImagePath"] for e in val["items"]], ["images/leaf_0001.png", "images/leaf_0002.jpg"])
        self.assertEqual([e["outLabelPath"] for e in val["items"]], ["labels/leaf_0001.txt", "labels/leaf_0002.txt"])

        expected_items = [
            {"directory": e["directory"], "name": e["sourceName"], "fingerprint": e["fingerprint"], "outStem": e["outStem"], "outSubdir": e["outSubdir"]}
            for e in val["items"]
        ]
        base_req = {
            "sources": [self.src],
            "sourceIds": ["dir-1"],
            "destination": self.dest,
            "content": "both",
            "items": items,
            "project": {"id": "p1", "name": "Tea"},
            "classes": classes,
            "annotationRevision": 2,
            "recipe": None,
            "steps": [],
            "folderName": "tea-leaves",
            "layout": "flat",
            "pattern": "leaf_{index:04}",
            "startIndex": 1,
            "padding": 4,
            "expectedItems": expected_items,
        }

        folder_res = delivery_export({**base_req, "targetKind": "folder"})
        self.assertEqual(folder_res["status"], "ok")
        folder_path = folder_res["value"]["path"]
        self.assertEqual(folder_res["value"]["name"], "tea-leaves-v1")

        # Empty YOLO label for confirmed negative.
        with open(os.path.join(folder_path, "labels", "leaf_0002.txt"), encoding="utf-8") as f:
            self.assertEqual(f.read(), "")
        with open(os.path.join(folder_path, "labels", "leaf_0001.txt"), encoding="utf-8") as f:
            self.assertEqual(f.read().strip(), "0 0.300000 0.450000 0.400000 0.500000")
        with open(os.path.join(folder_path, "classes.txt"), encoding="utf-8") as f:
            self.assertEqual(f.read().splitlines(), ["Leaf", "Spot"])
        with open(os.path.join(folder_path, "manifest.json"), encoding="utf-8") as f:
            manifest = json.load(f)
        self.assertEqual(manifest["classes"], ["Leaf", "Spot"])
        self.assertNotIn(self.root, json.dumps(manifest))

        # Second folder export creates v2 without overwriting v1.
        folder_res_2 = delivery_export({**base_req, "targetKind": "folder"})
        self.assertEqual(folder_res_2["status"], "ok")
        self.assertEqual(folder_res_2["value"]["name"], "tea-leaves-v2")
        self.assertTrue(os.path.isdir(folder_path))

        # ZIP export produces identical file paths and contents under tea-leaves-v1/.
        zip_dir = os.path.join(self.root, "zips")
        os.makedirs(zip_dir)
        zip_res = delivery_export({**base_req, "destination": zip_dir, "targetKind": "zip"})
        self.assertEqual(zip_res["status"], "ok")
        zip_path = os.path.join(zip_dir, zip_res["value"]["zipFile"])
        with zipfile.ZipFile(zip_path, "r") as zf:
            names = sorted(zf.namelist())
            self.assertEqual(names, [
                "tea-leaves-v1/classes.txt",
                "tea-leaves-v1/images/leaf_0001.png",
                "tea-leaves-v1/images/leaf_0002.jpg",
                "tea-leaves-v1/labels/leaf_0001.txt",
                "tea-leaves-v1/labels/leaf_0002.txt",
                "tea-leaves-v1/manifest.json",
            ])
            self.assertEqual(zf.read("tea-leaves-v1/labels/leaf_0001.txt").decode("utf-8").strip(), "0 0.300000 0.450000 0.400000 0.500000")
            self.assertEqual(zf.read("tea-leaves-v1/labels/leaf_0002.txt").decode("utf-8"), "")
            self.assertEqual(zf.read("tea-leaves-v1/classes.txt").decode("utf-8").splitlines(), ["Leaf", "Spot"])

    def test_crop_applied_once_and_requires_affected_review_confirmation(self):
        fp1 = _write_image(os.path.join(self.src, "leaf.png"), (100, 100), (20, 120, 40))
        classes = [{"id": "c1", "name": "Leaf", "color": "#00805a"}]
        # Box occupies x=[0, 0.5], y=[0, 0.5]. Cropping x1=25..100, y1=0..100 clips the left half!
        items = [{"source": 0, "name": "leaf.png", "fingerprint": fp1, "revision": "r1", "boxes": [[0, 0.0, 0.0, 0.5, 0.5]]}]
        steps = [{"op": "crop", "x1": 25, "y1": 0, "x2": 100, "y2": 100}]

        preview = delivery_preview({
            "sources": [self.src], "sourceIds": ["d1"], "content": "both", "items": items, "classes": classes,
            "steps": steps, "folderName": "cropped", "layout": "flat", "pattern": "{stem}", "startIndex": 1, "padding": 4,
        })
        self.assertEqual(preview["status"], "ok")
        val = preview["value"]
        self.assertEqual(val["cutBoxes"], 1)
        self.assertEqual(len(val["affectedImages"]), 1)
        self.assertEqual(val["items"][0]["outWidth"], 75)
        self.assertEqual(val["items"][0]["outHeight"], 100)

        exp = [{"directory": "d1", "name": "leaf.png", "fingerprint": fp1, "outStem": "leaf", "outSubdir": ""}]
        req = {
            "sources": [self.src], "sourceIds": ["d1"], "destination": self.dest, "targetKind": "folder",
            "content": "both", "items": items, "project": {"id": "p1", "name": "Tea"}, "classes": classes,
            "annotationRevision": 1, "recipe": {"id": "r1", "name": "Crop", "revision": 1}, "steps": steps,
            "folderName": "cropped", "layout": "flat", "pattern": "{stem}", "startIndex": 1, "padding": 4,
            "expectedItems": exp, "confirmedAffectedReview": False,
        }
        # Refused until user confirms review of affected images.
        blocked = delivery_export(req)
        self.assertEqual(blocked["status"], "conflict")

        ok = delivery_export({**req, "confirmedAffectedReview": True})
        self.assertEqual(ok["status"], "ok")
        out_img = os.path.join(ok["value"]["path"], "images", "leaf.png")
        with Image.open(out_img) as img:
            # Crop applied once -> 75x100 (not 50x100).
            self.assertEqual(img.size, (75, 100))
        with open(os.path.join(ok["value"]["path"], "labels", "leaf.txt"), encoding="utf-8") as f:
            # Surviving box is x=[0, 25/75], y=[0, 0.5] -> cx=1/6, cy=0.25, w=1/3, h=0.5.
            parts = [float(x) for x in f.read().strip().split()[1:]]
            self.assertAlmostEqual(parts[0], 25 / 75 / 2, places=4)
            self.assertAlmostEqual(parts[2], 25 / 75, places=4)

    def test_image_only_without_classes_collisions_changed_source_and_low_disk(self):
        src2 = os.path.join(self.root, "photos2")
        os.makedirs(src2)
        fp1 = _write_image(os.path.join(self.src, "dup.png"), (60, 40), (10, 20, 30))
        _write_image(os.path.join(src2, "DUP.jpg"), (60, 40), (40, 50, 60))

        # Case-insensitive collision in flat layout with {stem}.
        colliding = delivery_preview({
            "sources": [self.src, src2], "sourceIds": ["d1", "d2"], "content": "images", "items": [], "classes": [],
            "steps": [], "folderName": "clean", "layout": "flat", "pattern": "{stem}", "startIndex": 1, "padding": 4,
        })
        self.assertEqual(colliding["status"], "ok")
        self.assertFalse(colliding["value"]["valid"])
        self.assertEqual(len(colliding["value"]["collisions"]), 1)

        # Invalid pattern & reserved folder name.
        bad_pat = delivery_preview({
            "sources": [self.src], "sourceIds": ["d1"], "content": "images", "items": [], "classes": [],
            "steps": [], "folderName": "CON", "layout": "flat", "pattern": "../{bad}", "startIndex": 1, "padding": 4,
        })
        self.assertFalse(bad_pat["value"]["valid"])
        self.assertIn("folderError", bad_pat["value"])
        self.assertIn("patternError", bad_pat["value"])

        # Image-only with numbering resolves collision without needing any classes or reviews.
        resolved = delivery_preview({
            "sources": [self.src, src2], "sourceIds": ["d1", "d2"], "content": "images", "items": [], "classes": [],
            "steps": [], "folderName": "clean", "layout": "flat", "pattern": "{stem}_{index:04}", "startIndex": 1, "padding": 4,
        })
        self.assertTrue(resolved["value"]["valid"])
        exp = [
            {"directory": e["directory"], "name": e["sourceName"], "fingerprint": e["fingerprint"], "outStem": e["outStem"], "outSubdir": e["outSubdir"]}
            for e in resolved["value"]["items"]
        ]

        # Low disk space check refuses cleanly and leaves dest untouched.
        low_disk = delivery_export({
            "sources": [self.src, src2], "sourceIds": ["d1", "d2"], "destination": self.dest, "targetKind": "folder",
            "content": "images", "items": [], "project": {"id": "p1", "name": "P"}, "classes": [],
            "annotationRevision": 0, "recipe": None, "steps": [], "folderName": "clean", "layout": "flat",
            "pattern": "{stem}_{index:04}", "startIndex": 1, "padding": 4, "expectedItems": exp, "minFreeBytes": 100,
        })
        self.assertEqual(low_disk["status"], "error")
        self.assertEqual(os.listdir(self.dest), [])

        # Modify source file after preview -> export rejects with conflict!
        _write_image(os.path.join(self.src, "dup.png"), (60, 40), (200, 10, 10))
        changed = delivery_export({
            "sources": [self.src, src2], "sourceIds": ["d1", "d2"], "destination": self.dest, "targetKind": "folder",
            "content": "images", "items": [], "project": {"id": "p1", "name": "P"}, "classes": [],
            "annotationRevision": 0, "recipe": None, "steps": [], "folderName": "clean", "layout": "flat",
            "pattern": "{stem}_{index:04}", "startIndex": 1, "padding": 4, "expectedItems": exp,
        })
        self.assertEqual(changed["status"], "conflict")
        self.assertEqual(os.listdir(self.dest), [])

        # Fresh preview succeeds with 0 classes and no labels directory.
        fresh = delivery_preview({
            "sources": [self.src], "sourceIds": ["d1"], "content": "images", "items": [], "classes": [],
            "steps": [], "folderName": "clean", "layout": "flat", "pattern": "{stem}", "startIndex": 1, "padding": 4,
        })
        exp_fresh = [
            {"directory": e["directory"], "name": e["sourceName"], "fingerprint": e["fingerprint"], "outStem": e["outStem"], "outSubdir": e["outSubdir"]}
            for e in fresh["value"]["items"]
        ]
        done = delivery_export({
            "sources": [self.src], "sourceIds": ["d1"], "destination": self.dest, "targetKind": "folder",
            "content": "images", "items": [], "project": {"id": "p1", "name": "P"}, "classes": [],
            "annotationRevision": 0, "recipe": None, "steps": [], "folderName": "clean", "layout": "flat",
            "pattern": "{stem}", "startIndex": 1, "padding": 4, "expectedItems": exp_fresh,
        })
        self.assertEqual(done["status"], "ok")
        self.assertEqual(done["value"]["imageCount"], 1)
        self.assertEqual(done["value"]["labelCount"], 0)
        self.assertFalse(os.path.exists(os.path.join(done["value"]["path"], "labels")))
        self.assertNotEqual(fp1, fresh["value"]["items"][0]["fingerprint"])


if __name__ == "__main__":
    unittest.main()
