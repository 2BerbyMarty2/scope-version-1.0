"""Tries a YOLO detection model on one project image for the local S.C.O.P.E. server.

    python -m vision.project_predict ROOT NAME FINGERPRINT MODEL_ID WEIGHTS_PATH

Prints one JSON line. WEIGHTS_PATH is an absolute .pt path that the server has already checked (loading a .pt
file can run code, so never pass an untrusted one). The image and the weights are only read, and nothing is
downloaded. The reply's shape is `predictionSchema` in client/src/data/predictionSchema.ts.
"""

import base64
import contextlib
import hashlib
import io
import json
import math
import os
import sys

from file_manager import project_images, status

# A low floor: the page filters higher.
MIN_CONFIDENCE = 0.05
MAX_BOXES = 300


class Refused(Exception):
    """Something the user has to be told; the message is shown as it is."""


def to_boxes(xyxy, confidences, class_indexes, width, height):
    """Pixel corners (x1, y1, x2, y2) as fractions of a width x height image, highest confidence first.

    Boxes are cut to the image, empty ones are dropped, and x + width and y + height never pass 1.
    """
    boxes = []
    for corners, confidence, class_index in zip(xyxy, confidences, class_indexes):
        values = [float(value) for value in corners]
        confidence = float(confidence)
        if not all(math.isfinite(value) for value in (*values, confidence)):
            continue
        x, box_width = _span(values[0], values[2], width)
        y, box_height = _span(values[1], values[3], height)
        if box_width <= 0 or box_height <= 0:
            continue
        boxes.append({
            "classIndex": int(class_index),
            "confidence": min(max(confidence, 0.0), 1.0),
            "x": x, "y": y, "width": box_width, "height": box_height,
        })
    boxes.sort(key=lambda box: box["confidence"], reverse=True)
    return boxes[:MAX_BOXES]


def _span(start, end, size):
    start = min(max(start / size, 0.0), 1.0)
    end = min(max(end / size, 0.0), 1.0)
    length = end - start
    # Rounding can put start + length a hair past the edge.
    while length > 0 and start + length > 1.0:
        length = math.nextafter(length, 0.0)
    return start, length


@contextlib.contextmanager
def _stdout_to_stderr():
    """Keeps whatever the libraries print, from Python or from C, out of the JSON reply."""
    sys.stdout.flush()
    saved = os.dup(1)
    try:
        os.dup2(2, 1)
        with contextlib.redirect_stdout(sys.stderr):
            yield
    finally:
        sys.stdout.flush()
        os.dup2(saved, 1)
        os.close(saved)


def _weights_revision(path):
    digest = hashlib.sha256()
    with open(path, "rb") as file:
        for chunk in iter(lambda: file.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()[:12]


def _import_yolo():
    # Both must be set before Ultralytics is imported: no "am I online" lookups, and no installing packages.
    os.environ["YOLO_OFFLINE"] = "true"
    os.environ["YOLO_AUTOINSTALL"] = "false"
    try:
        import torch
        from ultralytics import YOLO
    except ImportError as error:
        package = (error.name or "Ultralytics").split(".")[0]
        raise Refused(f"Install {package} in the local Python environment to try a model.") from error
    return torch, YOLO


def _load(YOLO, weights):
    try:
        model = YOLO(weights)
        task = model.task
    except Exception as error:
        print(f"Loading {weights} failed: {error!r}", file=sys.stderr)
        raise Refused("The model's weights file could not be loaded. It may be damaged or not a YOLO model.") from error
    if task != "detect":
        raise Refused("Only object detection models can be tried for now.")
    return model


def _infer(torch, YOLO, weights, image):
    """Gives (model, result, device), falling back to the processor if the graphics card fails."""
    mps = getattr(torch.backends, "mps", None)
    device = "mps" if mps is not None and mps.is_available() else "cuda" if torch.cuda.is_available() else "cpu"
    while True:
        # A new model for each try: Ultralytics keeps the first device it was given.
        model = _load(YOLO, weights)
        try:
            result = model.predict(
                image, device=device, conf=MIN_CONFIDENCE, max_det=MAX_BOXES, save=False, verbose=False,
            )[0]
            return model, result, device
        except Exception as error:
            print(f"Running the model on {device} failed: {error!r}", file=sys.stderr)
            if device == "cpu":
                raise Refused("The model could not run on this image.") from error
            device = "cpu"


def _to_rgb(image):
    """8-bit RGB. Pillow's own conversion clips 16-bit grayscale to almost all white."""
    if image.mode.startswith("I;16") or image.mode == "I":
        image = image.convert("I").point(lambda value: value * (1 / 256)).convert("L")
    return image.convert("RGB")


def _run(source, model_id, weights):
    from PIL import Image, ImageOps

    # Ultralytics drops apostrophes from a path, and then may try to download a model with that file name.
    if str(weights).strip().replace("'", "") != str(weights):
        raise Refused("The model's weights cannot be loaded from a folder with an apostrophe in its path.")
    torch, YOLO = _import_yolo()
    revision = _weights_revision(weights)
    with Image.open(io.BytesIO(source)) as opened:
        image = _to_rgb(ImageOps.exif_transpose(opened))
    # A Pillow image, not an array: Ultralytics would read an array as BGR.
    model, result, device = _infer(torch, YOLO, weights, image)

    names = model.names
    if not isinstance(names, dict):
        names = dict(enumerate(names))
    found = result.boxes
    width, height = image.size
    return {
        "modelId": model_id,
        "revision": revision,
        "device": device,
        # Ultralytics' own timing of this image; loading and setting up the model are not in it.
        "ms": sum(value or 0.0 for value in result.speed.values()),
        "width": width,
        "height": height,
        "classes": [str(names.get(index, index)) for index in range(max(names, default=-1) + 1)],
        "boxes": to_boxes(found.xyxy.tolist(), found.conf.tolist(), found.cls.tolist(), width, height),
    }


def predict(root, name, fingerprint, model_id, weights):
    result = project_images.run("image", root, "read", name, fingerprint)
    if result["status"] != "ok":
        return result
    if not os.path.isabs(weights) or not weights.lower().endswith(".pt") or not os.path.isfile(weights):
        return status.missing("The model's weights file was not found.")
    try:
        with _stdout_to_stderr():
            return status.ok(_run(base64.b64decode(result["value"]["base64"]), model_id, weights))
    except Refused as refusal:
        return status.error(str(refusal))
    except ImportError as error:
        return status.error(f"Install {error.name or 'the missing package'} in the local Python environment to try a model.")
    except Exception as error:  # the server needs a reply whatever went wrong
        print(f"Trying the model failed: {error!r}", file=sys.stderr)
        return status.error("The model could not be tried on this image.")


def main():
    root, name, fingerprint, model_id, weights = sys.argv[1:]
    try:
        result = predict(root, name, fingerprint, model_id, weights)
    except ImportError:
        result = status.error("Install Pillow in the local Python environment to open images.")
    print(json.dumps(result))


if __name__ == "__main__":
    main()
