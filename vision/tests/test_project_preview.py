import base64
import hashlib
import io
import os
import tempfile
import unittest

import numpy as np
from PIL import Image

from vision.project_preview import preview, run_steps

STEPS = [{"op": "flip_horizontal"}]


def pixels_of(reply):
    return np.asarray(Image.open(io.BytesIO(base64.b64decode(reply["value"]["base64"]))).convert("L"))


class SixteenBitPreview(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = os.path.realpath(folder.name)

    def write(self, name, array):
        path = os.path.join(self.root, name)
        Image.fromarray(array).save(path)
        with open(path, "rb") as file:
            data = file.read()
        return data, hashlib.sha256(data).hexdigest()

    def test_twelve_bit_values_show_contrast(self):
        ramp = np.tile(np.linspace(0, 4095, 256).astype(np.uint16), (16, 1))
        data, fingerprint = self.write("deep.png", ramp)
        reply = preview(self.root, "deep.png", fingerprint, STEPS)
        self.assertEqual(reply["status"], "ok")
        self.assertTrue(reply["value"]["stretched"])
        shown = pixels_of(reply)
        self.assertEqual((shown.min(), shown.max()), (0, 255))
        self.assertAlmostEqual(float(shown.mean()), 127.5, delta=3)
        # The file is untouched, and what folder runs and exports make of it is as before.
        with open(os.path.join(self.root, "deep.png"), "rb") as file:
            self.assertEqual(file.read(), data)
        output, _ = run_steps(data, STEPS)
        expected = np.asarray(Image.open(io.BytesIO(data)).convert("L"))[:, ::-1]
        np.testing.assert_array_equal(np.asarray(output.convert("L")), expected)

    def test_one_value_is_not_stretched_to_black_or_white(self):
        _, fingerprint = self.write("flat.png", np.full((8, 8), 32768, np.uint16))
        shown = pixels_of(preview(self.root, "flat.png", fingerprint, STEPS))
        self.assertTrue((shown == 128).all())

    def test_eight_bit_images_are_not_stretched(self):
        ramp = np.tile(np.arange(50, 100, dtype=np.uint8), (8, 1))
        _, fingerprint = self.write("plain.png", ramp)
        reply = preview(self.root, "plain.png", fingerprint, STEPS)
        self.assertFalse(reply["value"]["stretched"])
        np.testing.assert_array_equal(pixels_of(reply), ramp[:, ::-1])


if __name__ == "__main__":
    unittest.main()
