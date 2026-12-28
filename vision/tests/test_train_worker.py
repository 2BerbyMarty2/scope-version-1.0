import hashlib
import importlib.util
import json
import math
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest

from vision import train_worker as worker

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WEIGHTS = os.path.join(REPO, "models", "yolo11n", "yolo11n.pt")
STATUS_KEYS = {"state", "startedAt", "finishedAt", "updatedAt", "epoch", "device", "metrics", "error",
               "versions", "best"}
CAN_TRAIN = os.path.isfile(WEIGHTS) and importlib.util.find_spec("ultralytics") is not None


def make_dataset(folder, train=4, val=2, size=96):
    """A tiny export in dataset_export's layout: white squares on black."""
    from PIL import Image, ImageDraw

    images = []
    for split, count in (("train", train), ("val", val)):
        os.makedirs(os.path.join(folder, "images", split))
        os.makedirs(os.path.join(folder, "labels", split))
        for index in range(count):
            name = f"{split}_{index}"
            picture = Image.new("RGB", (size, size))
            left = 10 + index * 8
            ImageDraw.Draw(picture).rectangle([left, 20, left + 39, 59], fill="white")
            path = os.path.join(folder, "images", split, name + ".png")
            picture.save(path)
            with open(os.path.join(folder, "labels", split, name + ".txt"), "w") as file:
                file.write(f"0 {(left + 20) / size:.6f} {40 / size:.6f} {40 / size:.6f} {40 / size:.6f}\n")
            with open(path, "rb") as file:
                digest = hashlib.sha256(file.read()).hexdigest()
            images.append({"file": name + ".png", "split": split, "sha256": digest, "boxes": 1})
    with open(os.path.join(folder, "manifest.json"), "w") as file:
        json.dump({"manifestVersion": 1, "classes": [{"name": "square"}], "images": images}, file)
    with open(os.path.join(folder, "data.yaml"), "w") as file:
        file.write('train: images/train\nval: images/val\nnames:\n  0: "square"\n')
    return images


def snapshot(folder):
    found = {}
    for root, folders, files in os.walk(folder):
        for name in folders + files:
            path = os.path.join(root, name)
            relative = os.path.relpath(path, folder)
            if os.path.isdir(path):
                found[relative] = None
            else:
                with open(path, "rb") as file:
                    found[relative] = hashlib.sha256(file.read()).hexdigest()
    return found


class Folders(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = os.path.realpath(temporary.name)
        self.source = os.path.join(self.root, "export")
        self.run_dir = os.path.join(self.root, "run")
        os.makedirs(self.run_dir)

    def configure(self, **changes):
        base = os.path.join(self.run_dir, "base.pt")
        if not os.path.exists(base):
            with open(base, "wb") as file:
                file.write(b"not weights")
        config = {"dataset": self.source, "weights": base, "epochs": 1, "imageSize": 96, "batch": 2,
                  "device": "cpu", "seed": 0, **changes}
        with open(os.path.join(self.run_dir, "config.json"), "w") as file:
            json.dump(config, file)

    def start(self, *flags):
        with open(os.path.join(self.run_dir, "log.txt"), "wb") as log:
            return subprocess.Popen([sys.executable, "-m", "vision.train_worker", *flags, self.run_dir],
                                    cwd=REPO, stdout=log, stderr=subprocess.STDOUT)

    def finish(self):
        process = self.start()
        process.wait(timeout=600)
        return process.returncode, self.status()

    def status(self):
        with open(os.path.join(self.run_dir, "status.json")) as file:
            return json.load(file)

    def log(self):
        with open(os.path.join(self.run_dir, "log.txt"), errors="replace") as file:
            return file.read()

    def check_shape(self, status):
        self.assertEqual(set(status), STATUS_KEYS)
        self.assertIn(status["state"], ("running", "completed", "failed", "cancelled"))
        self.assertIn(status["device"], (None, "cpu", "mps", "cuda"))
        self.assertTrue(status["startedAt"].endswith("Z") and status["updatedAt"].endswith("Z"))
        self.assertEqual(status["epoch"], len(status["metrics"]))
        for entry in status["metrics"]:
            self.assertEqual(set(entry), {"epoch", *worker.METRIC_KEYS})
        for value in status["versions"].values():
            self.assertIsInstance(value, str)


class HelperTests(Folders):
    def test_metrics_keep_only_finite_numbers(self):
        entry = worker.epoch_metrics(2, {"train/box_loss": 1.5, "train/cls_loss": math.nan,
                                         "metrics/recall(B)": math.inf, "metrics/mAP50(B)": "x"})
        self.assertEqual(entry["epoch"], 2)
        self.assertEqual(entry["boxLoss"], 1.5)
        for key in ("clsLoss", "dflLoss", "precision", "recall", "map50", "map5095"):
            self.assertIsNone(entry[key])

    def test_device_choice(self):
        self.assertEqual(worker.pick_device("auto", True, True), "cuda")
        self.assertEqual(worker.pick_device("auto", False, True), "mps")
        self.assertEqual(worker.pick_device("auto", False, False), "cpu")
        self.assertEqual(worker.pick_device("cpu", True, True), "cpu")
        self.assertEqual(worker.pick_device("gpu", False, True), "mps")
        with self.assertRaises(worker.Refused):
            worker.pick_device("gpu", False, False)

    def test_status_is_replaced_whole(self):
        status = worker.Status(self.run_dir)
        status.write()
        status.add_epoch(worker.epoch_metrics(1, {}))
        status.finish("completed")
        self.check_shape(self.status())
        self.assertEqual(self.status()["finishedAt"], self.status()["updatedAt"])
        self.assertEqual(os.listdir(self.run_dir), ["status.json"])


class DatasetTests(Folders):
    def setUp(self):
        super().setUp()
        self.images = make_dataset(self.source)
        self.target = os.path.join(self.run_dir, "dataset")

    def copy(self, spare=0):
        _, classes, images = worker.read_manifest(self.source)
        worker.copy_dataset(self.source, self.target, classes, images, spare)

    def refused(self, part, **kwargs):
        with self.assertRaises(worker.Refused) as caught:
            self.copy(**kwargs)
        self.assertIn(part, str(caught.exception))

    def test_copies_without_touching_the_source(self):
        with open(os.path.join(self.source, "data.yaml"), "a") as file:
            file.write("download: exit 1\n")
        before = snapshot(self.source)
        self.copy()
        self.assertEqual(snapshot(self.source), before)
        with open(os.path.join(self.target, "data.yaml")) as file:
            text = file.read()
        self.assertNotIn("download", text)
        self.assertIn('0: "square"', text)
        self.assertEqual(len(os.listdir(os.path.join(self.target, "images", "train"))), 4)

    def test_changed_image(self):
        with open(os.path.join(self.source, "images", "val", "val_0.png"), "ab") as file:
            file.write(b"x")
        self.refused("has changed")

    def test_missing_files(self):
        os.remove(os.path.join(self.source, "labels", "train", "train_1.txt"))
        self.refused("train_1.txt")

    def test_bad_label(self):
        with open(os.path.join(self.source, "labels", "train", "train_1.txt"), "w") as file:
            file.write("7 0.5 0.5 0.1 0.1\n")
        self.refused("label file")

    def test_no_boxes(self):
        for index in range(4):
            open(os.path.join(self.source, "labels", "train", f"train_{index}.txt"), "w").close()
        self.refused("no boxes")

    def test_no_space(self):
        self.refused("disk space", spare=1 << 62)

    def test_no_manifest_or_split(self):
        path = os.path.join(self.source, "manifest.json")
        with open(path) as file:
            manifest = json.load(file)
        manifest["images"] = [image for image in manifest["images"] if image["split"] == "train"]
        with open(path, "w") as file:
            json.dump(manifest, file)
        self.refused("validation")
        os.remove(path)
        self.refused("manifest.json")

    def test_unsafe_file_name(self):
        path = os.path.join(self.source, "manifest.json")
        with open(path) as file:
            manifest = json.load(file)
        manifest["images"][0]["file"] = "../../escape.png"
        with open(path, "w") as file:
            json.dump(manifest, file)
        self.refused("cannot be read")


class ProcessTests(Folders):
    def setUp(self):
        super().setUp()
        make_dataset(self.source)

    def test_cancel_before_start(self):
        self.configure()
        open(os.path.join(self.run_dir, "cancel"), "w").close()
        code, status = self.finish()
        self.assertEqual(code, 0, self.log())
        self.check_shape(status)
        self.assertEqual((status["state"], status["error"], status["best"]), ("cancelled", None, None))
        self.assertIsNotNone(status["finishedAt"])
        self.assertFalse(os.path.exists(os.path.join(self.run_dir, "dataset")))

    def test_failure_is_reported(self):
        os.remove(os.path.join(self.source, "images", "train", "train_0.png"))
        self.configure()
        code, status = self.finish()
        self.assertEqual(code, 1)
        self.check_shape(status)
        self.assertEqual(status["state"], "failed")
        self.assertIn("train_0.png", status["error"])
        self.assertFalse(os.path.exists(os.path.join(self.run_dir, "dataset")))

    def test_damaged_settings(self):
        with open(os.path.join(self.run_dir, "config.json"), "w") as file:
            file.write("{")
        _, status = self.finish()
        self.assertEqual(status["state"], "failed")
        self.assertIn("settings", status["error"])


@unittest.skipUnless(CAN_TRAIN, "needs Ultralytics and models/yolo11n/yolo11n.pt")
class TrainingTests(Folders):
    def setUp(self):
        super().setUp()
        make_dataset(self.source)
        shutil.copy(WEIGHTS, os.path.join(self.run_dir, "base.pt"))

    def assert_clean(self):
        self.assertFalse(os.path.exists(os.path.join(self.run_dir, "dataset")))
        self.assertFalse(os.path.exists(os.path.join(self.run_dir, "ultralytics")))
        self.assertTrue(os.path.isfile(os.path.join(self.run_dir, "manifest.json")))
        self.assertNotIn("download", self.log().lower())

    def test_one_epoch(self):
        self.configure()
        before = snapshot(self.source)
        code, status = self.finish()
        self.assertEqual(code, 0, self.log())
        self.check_shape(status)
        self.assertEqual(status["state"], "completed", self.log())
        self.assertEqual((status["epoch"], status["device"], status["error"]), (1, "cpu", None))
        self.assertIsNotNone(status["metrics"][0]["boxLoss"])
        self.assertIsNotNone(status["metrics"][0]["map50"])
        self.assertEqual(set(status["versions"]), {"python", "torch", "ultralytics"})
        self.assertTrue(os.path.isfile(os.path.join(self.run_dir, status["best"])))
        self.assertEqual(snapshot(self.source), before)
        self.assert_clean()

    def cancel_after_first_epoch(self, stop):
        self.configure(epochs=500)
        process = self.start()
        self.addCleanup(process.kill)
        deadline = time.monotonic() + 300
        while time.monotonic() < deadline and process.poll() is None:
            try:
                if self.status()["epoch"] >= 1:
                    break
            except FileNotFoundError:
                pass
            time.sleep(0.2)
        stop(process)
        process.wait(timeout=120)
        status = self.status()
        self.check_shape(status)
        self.assertEqual((status["state"], status["error"]), ("cancelled", None), self.log())
        self.assertGreaterEqual(status["epoch"], 1)
        self.assertTrue(os.path.isfile(os.path.join(self.run_dir, status["best"])))
        self.assert_clean()

    def test_resume_after_cancel(self):
        self.configure(epochs=4)
        process = self.start()
        self.addCleanup(process.kill)
        cancel = os.path.join(self.run_dir, "cancel")
        deadline = time.monotonic() + 300
        while time.monotonic() < deadline and process.poll() is None:
            try:
                if self.status()["epoch"] >= 1:
                    break
            except FileNotFoundError:
                pass
            time.sleep(0.01)
        open(cancel, "w").close()
        process.wait(timeout=120)
        first = self.status()
        self.assertEqual(first["state"], "cancelled", self.log())
        done = first["epoch"]
        self.assertLess(done, 4, "training finished before it could be cancelled")

        # What the server does before it starts the worker again.
        os.remove(cancel)
        with open(os.path.join(self.run_dir, "status.json"), "w") as file:
            json.dump({**first, "state": "running", "finishedAt": None, "best": None, "resumedFromEpoch": done}, file)
        process = self.start("--resume")
        process.wait(timeout=600)
        status = self.status()
        self.assertEqual((process.returncode, status["state"]), (0, "completed"), self.log())
        self.assertEqual([entry["epoch"] for entry in status["metrics"]], [1, 2, 3, 4], self.log())
        self.assertEqual(status["metrics"][:done], first["metrics"])
        self.assertEqual((status["resumedFromEpoch"], status["startedAt"]), (done, first["startedAt"]))
        self.assertTrue(os.path.isfile(os.path.join(self.run_dir, status["best"])))
        self.assert_clean()

    def test_resume_without_a_checkpoint(self):
        self.configure()
        self.assertEqual(self.start("--resume").wait(timeout=120), 1)
        self.assertIn("no checkpoint", self.status()["error"])

    def test_cancel_file(self):
        self.cancel_after_first_epoch(lambda _: open(os.path.join(self.run_dir, "cancel"), "w").close())

    def test_sigterm(self):
        self.cancel_after_first_epoch(lambda process: process.send_signal(signal.SIGTERM))


if __name__ == "__main__":
    unittest.main()
