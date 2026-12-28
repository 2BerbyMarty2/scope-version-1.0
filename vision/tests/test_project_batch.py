import json
import os
import signal
import subprocess
import sys
import tempfile
import unittest

from PIL import Image

from vision.project_batch import batch, output_names

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
INVERT = [{"op": "invert"}]


class ProjectBatchTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        base = os.path.realpath(temporary.name)
        self.source = os.path.join(base, "My Photos")
        self.out = os.path.join(base, "out")
        os.mkdir(self.source)
        os.mkdir(self.out)

    def image(self, name, color=(255, 0, 0), size=(20, 10), **options):
        Image.new("RGB", size, color).save(os.path.join(self.source, name), **options)

    def request(self, steps=INVERT, **change):
        return {"source": self.source, "destination": self.out, "steps": steps, "name": "Leaves", **change}

    def originals(self):
        result = {}
        for name in sorted(os.listdir(self.source)):
            with open(os.path.join(self.source, name), "rb") as file:
                result[name] = file.read()
        return result

    def test_writes_a_new_numbered_folder(self):
        for name in ("a.jpg", "a.png", "b.png"):
            self.image(name)
        before = self.originals()
        seen = []

        first = batch(self.request(), lambda *now: seen.append(now))["value"]
        second = batch(self.request())["value"]

        self.assertEqual([first["name"], second["name"]], ["my-photos-preprocessed-v1", "my-photos-preprocessed-v2"])
        self.assertEqual((first["written"], first["failed"]), (3, []))
        self.assertEqual(sorted(os.listdir(first["path"])), ["a_jpg.png", "a_png.png", "b.png", "preprocessing.json"])
        self.assertEqual(seen, [(1, 3), (2, 3), (3, 3)])
        self.assertEqual(self.originals(), before)
        with Image.open(os.path.join(first["path"], "b.png")) as output:
            self.assertEqual(output.getpixel((0, 0)), (0, 255, 255))
        with open(os.path.join(first["path"], "preprocessing.json"), encoding="utf-8") as file:
            text = file.read()
        self.assertNotIn(os.path.dirname(self.source), text)
        self.assertEqual(json.loads(text)["source"], "My Photos")

    def test_turns_images_upright(self):
        exif = Image.Exif()
        exif[274] = 6
        self.image("turned.jpg", exif=exif)

        value = batch(self.request())["value"]

        with Image.open(os.path.join(value["path"], "turned.png")) as output:
            self.assertEqual(output.size, (10, 20))

    def test_names_never_collide(self):
        names = output_names(["a.jpg", "A.png", "a_jpg.png", "é.png", "é.jpg", "x" * 250 + ".png"])
        self.assertEqual(len({name.casefold() for name in names}), 6)
        self.assertLessEqual(max(len(name.encode()) for name in names), 255)

    def test_an_image_that_fails_is_listed(self):
        self.image("big.png", size=(40, 40))
        self.image("small.png", size=(4, 4))
        with open(os.path.join(self.source, "broken.png"), "wb") as file:
            file.write(b"not an image")

        value = batch(self.request([{"op": "crop", "x1": 10, "y1": 10, "x2": 30, "y2": 30}]))["value"]

        self.assertEqual(value["written"], 1)
        self.assertEqual([entry["name"] for entry in value["failed"]], ["broken.png", "small.png"])
        self.assertTrue(all(entry["reason"] for entry in value["failed"]))
        self.assertEqual(sorted(os.listdir(value["path"])), ["big.png", "preprocessing.json"])

    def test_publishes_nothing_when_a_step_fails_everywhere(self):
        self.image("a.png")
        self.image("b.png")

        result = batch(self.request([{"op": "invert"}, {"op": "crop", "x1": 9, "y1": 9, "x2": 1, "y2": 1}]))

        self.assertEqual((result["status"], result["step"]), ("error", 1))
        self.assertIn("a.png", result["message"])
        self.assertEqual(os.listdir(self.out), [])

    def test_refuses_what_it_cannot_run(self):
        self.assertEqual(batch(self.request())["status"], "missing")  # no images
        self.image("a.png")
        self.assertEqual(batch(self.request([]))["status"], "error")
        self.assertEqual(batch(self.request(destination=self.out + "-gone"))["status"], "missing")
        link = self.out + "-link"
        os.symlink(self.source, link)
        self.assertEqual(batch(self.request(source=link))["status"], "denied")
        self.assertEqual(os.listdir(self.out), [])

    @unittest.skipIf(sys.platform == "win32", "Windows has no SIGTERM to handle")
    def test_stopping_removes_the_unfinished_folder(self):
        for index in range(40):
            self.image(f"{index}.png", size=(1500, 1500))
        process = subprocess.Popen(
            [sys.executable, "-m", "vision.project_batch"], cwd=ROOT, text=True,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
        process.stdin.write(json.dumps(self.request([{"op": "bilateral_filter", "diameter": 15}])))
        process.stdin.close()
        self.assertEqual(json.loads(process.stderr.readline())["total"], 40)
        self.assertEqual(len(os.listdir(self.out)), 1)

        process.send_signal(signal.SIGTERM)
        process.wait(timeout=60)

        self.assertNotEqual(process.returncode, 0)
        self.assertEqual(os.listdir(self.out), [])
        process.stdout.close()
        process.stderr.close()


if __name__ == "__main__":
    unittest.main()
