"""Runs preprocessing steps on every image of a folder and writes the results to a new folder.

    python -m vision.project_batch

Reads {"source": folder, "destination": folder, "steps": [...], "name": project name} from stdin and prints one
JSON result. While it works, progress goes to stderr as JSON lines. The originals are only read. The new folder
is built under a hidden name, read back, and only then renamed to <source folder>-preprocessed-vN.
"""

import base64
import datetime
import hashlib
import io
import json
import os
import re
import shutil
import signal
import sys
import time
import unicodedata
import uuid
from collections import Counter

from dataset_export.dataset import _publish
from file_manager import Directory, project_images, status

from .project_preview import StepFailed, run_steps

# Leaves room for a suffix and ".png" within the 255 bytes a file name may have.
MAX_STEM_BYTES = 200


def _silent(*_):
    pass


def _key(name):
    """Equal for names that some disks treat as the same file."""
    return unicodedata.normalize("NFC", name).casefold()


def _shortened(stem):
    return stem.encode("utf-8")[:MAX_STEM_BYTES].decode("utf-8", "ignore")


def output_names(names):
    """A PNG name for each source name. Sources that differ only in their extension keep it in the name."""
    parts = [os.path.splitext(name) for name in names]
    shared = Counter(_key(_shortened(stem)) for stem, _ in parts)
    used, result = set(), []
    for stem, extension in parts:
        stem = _shortened(stem)
        base = f"{stem}_{extension[1:].lower()}" if shared[_key(stem)] > 1 else stem
        candidate, number = base, 1
        while _key(candidate) in used:
            number += 1
            candidate = f"{base}_{number}"
        used.add(_key(candidate))
        result.append(candidate + ".png")
    return result


def _checked(root, what):
    if not os.path.isdir(root):
        return status.missing(f"The {what} folder is no longer available.")
    if os.path.realpath(root) != root:
        return status.denied(f"The {what} folder changed. Confirm it again.")
    return None


def _process(source, name, steps):
    """One image as (PNG bytes, width, height). Raises ValueError or StepFailed."""
    read = project_images.run("image", source, "read", name)
    if read["status"] != "ok":
        raise ValueError(read["message"])
    image, _ = run_steps(base64.b64decode(read["value"]["base64"]), steps)
    with io.BytesIO() as file:
        image.save(file, "PNG", compress_level=3, exif=b"")
        return file.getvalue(), *image.size


def _verify(folder, images):
    """Reads the finished folder back. Raises ValueError when anything is not as recorded."""
    from PIL import Image

    expected = {_key(image["file"]) for image in images} | {"preprocessing.json"}
    found = [_key(name) for name in os.listdir(folder)]
    if len(found) != len(expected) or set(found) != expected:
        raise ValueError("The new folder is incomplete.")
    for image in images:
        with open(os.path.join(folder, image["file"]), "rb") as file:
            data = file.read()
        if hashlib.sha256(data).hexdigest() != image["sha256"]:
            raise ValueError(f"{image['file']} was not written correctly.")
        with Image.open(io.BytesIO(data)) as opened:
            if opened.size != (image["width"], image["height"]):
                raise ValueError(f"{image['file']} has the wrong size.")


def batch(request, report=_silent):
    source, destination, steps = request["source"], request["destination"], request["steps"]
    # A missing package stops the run here. Below, an error belongs to one image.
    import cv2, numpy, PIL  # noqa: F401

    failure = _checked(source, "source") or _checked(destination, "destination")
    if failure:
        return failure
    if not steps:
        return status.error("Add at least one step.")
    listed = project_images.folder_images(Directory(source, "read"))
    if listed["status"] != "ok":
        return listed
    names = [entry["name"] for entry in listed["value"]]
    if not names:
        return status.missing("There are no images in this folder.")

    folder = os.path.basename(source)
    images, failed, broken = [], [], []
    stage = os.path.join(destination, f".scope-batch-{uuid.uuid4().hex}")
    try:
        os.mkdir(stage)
        for done, (name, output) in enumerate(zip(names, output_names(names)), 1):
            try:
                data, width, height = _process(source, name, steps)
            except Exception as error:  # one bad image is listed, whatever it raised
                if isinstance(error, StepFailed):
                    broken.append(error.step)
                # A system message can hold the full path, which the manifest must not.
                failed.append({"name": name, "reason": str(error).replace(source, folder) or "Could not be processed."})
            else:
                # Outside the `try`: a destination that can't be written to stops the whole run.
                with open(os.path.join(stage, output), "xb") as file:
                    file.write(data)
                images.append({
                    "file": output, "source": name, "width": width, "height": height,
                    "sha256": hashlib.sha256(data).hexdigest(),
                })
            report(done, len(names))

        if not images:
            first = f"{failed[0]['name']}: {failed[0]['reason']}"
            result = status.error(f"No image could be processed, so nothing was saved. {first}")
            if len(broken) == len(names) and len(set(broken)) == 1:
                result["step"] = broken[0]
            return result

        manifest = {
            "manifestVersion": 1,
            "createdAt": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
            # Folder names only: the output may be shared, and full paths name the user.
            "project": request["name"], "source": folder, "steps": steps, "images": images, "failed": failed,
        }
        with open(os.path.join(stage, "preprocessing.json"), "w", encoding="utf-8") as file:
            json.dump(manifest, file, indent=2, ensure_ascii=False)
        _verify(stage, images)
        slug = re.sub(r"[^a-z0-9]+", "-", folder.lower()).strip("-")[:47].strip("-") or "images"
        name = _publish(stage, destination, f"{slug}-preprocessed")
    except ValueError as error:
        return status.error(str(error))
    finally:
        # Gone already after publishing. Anything still here is unfinished.
        shutil.rmtree(stage, ignore_errors=True)
    return status.ok({"name": name, "path": os.path.join(destination, name), "written": len(images), "failed": failed})


def progress():
    last = [0.0]

    def report(done, total):
        now = time.monotonic()
        if done == total or now - last[0] >= 0.2:
            last[0] = now
            print(json.dumps({"done": done, "total": total}), file=sys.stderr, flush=True)

    return report


def _stop_cleanly():
    """A stopped run must still remove its unfinished folder, which a plain signal would leave."""
    # SIGHUP (the terminal closing) is not on Windows.
    names = [signal.SIGTERM, signal.SIGINT, getattr(signal, "SIGHUP", None)]

    def stop(*_):
        # Only the first counts: another must not cut the removal short.
        for number in filter(None, names):
            signal.signal(number, signal.SIG_IGN)
        sys.exit(1)

    stop.cancels = True
    for number in filter(None, names):
        signal.signal(number, stop)


def main():
    _stop_cleanly()
    request = json.load(sys.stdin)
    try:
        result = batch(request, progress())
    except ImportError:
        result = status.error("Install numpy, OpenCV and Pillow in the local Python environment to preprocess images.")
    except OSError as error:
        result = status.error(f"The images could not be written: {error.strerror or error}.")
    print(json.dumps(result))


if __name__ == "__main__":
    main()
