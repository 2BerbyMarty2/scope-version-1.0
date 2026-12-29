"""Read-only image and folder operations for the local S.C.O.P.E. server."""

import base64
import hashlib
import io
import json
import os
import sys

from . import Directory, FileManager, status

FORMATS = {"png": "PNG", "jpg": "JPEG", "jpeg": "JPEG", "webp": "WEBP"}
MAX_BYTES = 20 * 1024 * 1024
PAGE_SIZE = 24
MAX_MOVED = 2000  # keeps the reply small; the next listing picks up the rest
files = FileManager()


def file_key(revision):
    """The revision without its change time, which renaming a file updates."""
    return revision.rsplit(":", 1)[0]


def choose(expected):
    picked = files.pick_folder(title="Confirm the directory assigned to this project")
    if picked["status"] != "ok":
        return picked
    selected = picked["value"]
    if selected is None:
        return status.missing("Folder selection was cancelled.")
    root = os.path.realpath(selected)
    if root != os.path.realpath(os.path.expanduser(expected)):
        return status.denied("Select the assigned directory, or change its path in Overview.")
    return status.ok(root)


def pick(start, title):
    """A folder chosen in the system picker, opened at `start` when that is a folder; None if cancelled."""
    start = os.path.expanduser(start) if start else ""
    picked = files.pick_folder(initial_path=start if os.path.isdir(start) else None, title=title)
    if picked["status"] != "ok" or picked["value"] is None:
        return picked
    return status.ok(os.path.normpath(picked["value"]))


def folder_images(directory):
    """The images directly inside a directory, sorted by name."""
    result = files.list(directory, "")
    if result["status"] != "ok":
        return result
    images = [
        {"name": entry["name"], "revision": entry["revision"]}
        for entry in result["value"]
        if entry["kind"] == "file" and entry["extension"] in FORMATS
        and "\\" not in entry["name"]
    ]
    images.sort(key=lambda entry: (entry["name"].casefold(), entry["name"]))
    return status.ok(images)


def run(operation, root, access, argument, expected="", listing=None):
    if operation == "choose":
        return choose(root)
    if operation == "pick":
        return pick(root, "Choose a directory for this project")
    if operation == "destination":
        result = pick(root, "Choose where to save")
        if result["status"] != "ok" or result["value"] is None:
            return result
        return status.ok(os.path.realpath(result["value"]))
    if access not in ("read", "both"):
        return status.denied("This directory does not allow reading.")
    if not os.path.isdir(root):
        return status.missing("The assigned directory is no longer available.")
    if os.path.realpath(root) != root:
        return status.denied("The assigned directory changed. Confirm it again.")
    directory = Directory(root, access)

    if operation == "reveal":
        return files.reveal(directory, argument)

    if operation == "list":
        result = folder_images(directory)
        if result["status"] != "ok":
            return result
        images = result["value"]
        listing = listing or {}
        reviews = listing.get("reviews", [])
        by_name = {review["name"]: review for review in reviews if not review.get("detached")}
        # Labels without a file here: saved under an earlier directory assignment, or for a file since
        # renamed. The same file on disk (device, inode, size, modified time) gets them back.
        names = {entry["name"] for entry in images}
        lost = {
            file_key(review["revision"]): review for review in reviews
            if review.get("id") and review["revision"] and (review.get("detached") or review["name"] not in names)
        }
        moved = []
        reviewed = 0
        needs_check = 0
        for entry in images:
            review = by_name.get(entry["name"])
            if review is None:
                review = lost.pop(file_key(entry["revision"]), None)
                if review:
                    moved.append([review["id"], entry["name"]])
            if review is None:
                entry["review"] = "unreviewed"
            elif review["revision"] == entry["revision"]:
                reviewed += 1
                entry["review"] = "empty" if review["empty"] else "reviewed"
            else:
                needs_check += 1
                entry["review"] = "check"
        # A filter only narrows the pages: `index` stays the place in the whole folder, which
        # previous and next walk.
        for position, entry in enumerate(images):
            entry["index"] = position
        wanted = {"unreviewed": ("unreviewed", "check"), "reviewed": ("reviewed", "empty")}.get(listing.get("filter"))
        matching = [entry for entry in images if not wanted or entry["review"] in wanted]
        offset = min(int(argument), max(0, (len(matching) - 1) // PAGE_SIZE * PAGE_SIZE))
        index = None
        anchor = listing.get("anchor")
        delta = listing.get("delta")
        if anchor and delta in (-1, 0, 1):
            position = next((i for i, entry in enumerate(images) if entry["name"] == anchor), None)
            if position is None:
                return status.missing("The selected image is no longer in this folder. Refresh the image list.")
            index = position + delta
            if not 0 <= index < len(images):
                return status.missing("There is no image in that direction.")
            shown = next((i for i, entry in enumerate(matching) if entry["index"] == index), None)
            if shown is not None:
                offset = shown // PAGE_SIZE * PAGE_SIZE
        end = offset + PAGE_SIZE
        return status.ok({
            "images": matching[offset:end], "next": end if end < len(matching) else None,
            "total": len(images), "matching": len(matching), "reviewed": reviewed, "needsCheck": needs_check,
            "offset": offset, "selectedIndex": index, "selected": None if index is None else images[index],
            "moved": moved[:MAX_MOVED],
        })

    if not argument or "/" in argument or "\\" in argument:
        return status.denied("Choose an image in the assigned directory.")
    extension = os.path.splitext(argument)[1].lower().lstrip(".")
    if extension not in FORMATS:
        return status.denied("This image format is not supported.")

    before = files.stat(directory, argument) if operation == "inspect" else None
    if before and before["status"] != "ok":
        return before
    result = files.read_bytes(directory, argument, start=0, end=MAX_BYTES)
    if result["status"] != "ok":
        return result
    source = result["value"]["data"]
    if len(source) > MAX_BYTES:
        return status.error("This image exceeds the 20 MiB size limit.")

    from PIL import Image, ImageOps, UnidentifiedImageError

    try:
        with Image.open(io.BytesIO(source), formats=[FORMATS[extension]]) as image:
            if image.width * image.height > 40_000_000:
                return status.error("This image exceeds the 40 megapixel limit.")
            if operation == "thumbnail":
                image.thumbnail((192, 192))
                with io.BytesIO() as output:
                    ImageOps.exif_transpose(image).convert("RGBA").save(output, "PNG")
                    source = output.getvalue()
                extension = "png"
            else:
                fingerprint = hashlib.sha256(source).hexdigest()
                if expected and expected != fingerprint:
                    return status.conflict("The image changed on disk. Open it again.")
                width, height = image.size
                if image.getexif().get(274) in (5, 6, 7, 8):
                    width, height = height, width
                image.load()
                if operation == "inspect":
                    after = files.stat(directory, argument)
                    if after["status"] != "ok":
                        return after
                    if before["value"]["revision"] != after["value"]["revision"]:
                        return status.conflict("The image changed while it was being read. Open it again.")
                    return status.ok({
                        "fingerprint": fingerprint, "width": width, "height": height,
                        "sourceRevision": after["value"]["revision"],
                    })
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        return status.error("This image could not be decoded.")

    mime = "image/" + ("jpeg" if extension == "jpg" else extension)
    return status.ok({"mime": mime, "base64": base64.b64encode(source).decode("ascii")})


def main():
    operation, root, access, argument, *extra = sys.argv[1:]
    if operation not in ("choose", "pick", "destination", "list", "thumbnail", "image", "inspect", "reveal"):
        raise ValueError("Unknown image operation")
    try:
        listing = json.load(sys.stdin) if operation == "list" else None
        result = run(operation, root, access, argument, *extra, listing=listing)
    except ImportError:
        result = status.error("Install Pillow in the local Python environment to open images.")
    print(json.dumps(result))


if __name__ == "__main__":
    main()
