"""Runs preprocessing steps on one project image for the local S.C.O.P.E. server.

    python -m vision.project_preview FOLDER NAME FINGERPRINT

Reads {"steps": [...], "boxes": [[x, y, width, height], ...]} from stdin, with the boxes as fractions of the
image, and prints one JSON result with the boxes where the steps moved them. The image is only read, never written.
"""

import base64
import io
import json
import sys

from file_manager import project_images, status

# The steps run at full size; only the picture sent back is made smaller, to fit a screen.
MAX_SIDE = 1600
MAX_PIXELS = 100_000_000


class StepFailed(Exception):
    """A step that does not work on this image. `step` is its position in the list."""

    def __init__(self, message, step):
        super().__init__(message)
        self.step = step


def display_source(source):
    """A 16-bit grayscale file as 8-bit PNG bytes with its contrast stretched, or None for other images.

    Only for showing on screen. Plain conversion cuts everything above 255 off, so a 12-bit picture comes out
    almost white.
    """
    import numpy as np
    from PIL import Image, ImageOps

    with Image.open(io.BytesIO(source)) as image:
        # Pillow has opened 16-bit grayscale as "I;16" or, in older versions, "I".
        if image.mode != "I" and not image.mode.startswith("I;16"):
            return None
        pixels = np.asarray(ImageOps.exif_transpose(image))
    low, high = np.percentile(pixels, (1, 99))
    if high <= low:  # nearly all one value
        low, high = float(pixels.min()), float(pixels.max())
    if high <= low:  # one value only: its own brightness on the 16-bit scale
        low, high = 0, 65535
    gray = np.clip((pixels - low) * (255.0 / (high - low)), 0, 255).round().astype(np.uint8)
    with io.BytesIO() as file:
        Image.fromarray(gray).save(file, "PNG", compress_level=1)
        return file.getvalue()


def run_steps(source, steps, boxes=()):
    """Run the steps on an image file's bytes. Gives a Pillow image and the LabelTracker."""
    import numpy as np
    from PIL import Image, ImageOps

    from . import ImageProcessor
    from .labels import LabelTracker

    with Image.open(io.BytesIO(source)) as image:
        rgb = np.asarray(ImageOps.exif_transpose(image).convert("RGB"))
    # OpenCV's order, which the steps expect. It is turned back once, below.
    current = ImageProcessor(rgb[:, :, ::-1].copy())

    labels = LabelTracker(boxes, current.width, current.height)
    for position, step in enumerate(steps):
        before = current
        try:
            current = before.apply_pipeline([step])
            labels.follow(before, step, current)
        except Exception as error:  # one bad step must be named, whatever it raised
            # OpenCV's own messages are about its source code, so only plain ones are passed on.
            message = str(error) if isinstance(error, ValueError) else "These settings do not work on this image."
            raise StepFailed(message, position) from error
        if current.width * current.height > MAX_PIXELS:
            raise StepFailed("The image became too large.", position)

    pixels = current.uint8 if current.uint8.ndim == 2 else current.to_rgb().uint8
    return Image.fromarray(pixels), labels


def preview(root, name, fingerprint, steps, boxes=()):
    result = project_images.run("image", root, "read", name, fingerprint)
    if result["status"] != "ok":
        return result
    source = base64.b64decode(result["value"]["base64"])
    # The preview alone works on a stretched copy. Folder runs and exports call run_steps on the file as it is.
    stretched = display_source(source)
    try:
        output, labels = run_steps(source if stretched is None else stretched, steps, boxes)
    except StepFailed as failure:
        return {**status.error(str(failure)), "step": failure.step}
    width, height = output.size
    output.thumbnail((MAX_SIDE, MAX_SIDE))
    with io.BytesIO() as file:
        output.save(file, "PNG", compress_level=1)
        data = base64.b64encode(file.getvalue()).decode("ascii")
    return status.ok({"width": width, "height": height, "base64": data, "boxes": labels.boxes(),
                      "stretched": stretched is not None})


def main():
    root, name, fingerprint = sys.argv[1:]
    try:
        request = json.load(sys.stdin)
        result = preview(root, name, fingerprint, request["steps"], request["boxes"])
    except ImportError:
        result = status.error("Install numpy, OpenCV and Pillow in the local Python environment to preview steps.")
    print(json.dumps(result))


if __name__ == "__main__":
    main()
