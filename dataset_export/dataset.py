"""Checks the labelled images of a project, splits them and writes the dataset folder.

A request has `sources` (confirmed folders) and `items`, one per reviewed image:
{"source": index, "name", "fingerprint", "revision", "boxes": [[class, x, y, width, height], ...]},
with boxes as fractions of the upright image, measured from its top left corner.
An export request may name a `format` from formats.py; without one it is "yolo-detect".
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
import uuid

from file_manager import Directory, project_images, status

from .formats import WRITERS

SPLITS = ("train", "val", "test")


def _silent(*_):
    pass


def _folders(sources, recursive=None):
    """What is in each source folder now, as {name: revision}, or the first failure."""
    found = []
    for index, root in enumerate(sources):
        if not os.path.isdir(root):
            return None, status.missing("An assigned directory is no longer available.")
        if os.path.realpath(root) != root:
            return None, status.denied("An assigned directory changed. Confirm it again.")
        is_recursive = bool(recursive[index]) if recursive and index < len(recursive) else False
        result = project_images.folder_images(Directory(root, "read"), recursive=is_recursive)
        if result["status"] != "ok":
            return None, result
        found.append({entry["name"]: entry["revision"] for entry in result["value"]})
    return found, None


def _state(root, item):
    """Reads the whole image: is it still the one that was labelled?"""
    result = project_images.run("inspect", root, "read", item["name"], item["fingerprint"])
    return {"ok": "ok", "missing": "missing", "conflict": "changed"}.get(result["status"], "unreadable")


def check(request, report=_silent):
    """A quick look: only images whose file changed since the review are read again."""
    folders, failure = _folders(request["sources"], request.get("recursive"))
    if failure:
        return failure
    states = []
    items = request["items"]
    for done, item in enumerate(items, 1):
        revision = folders[item["source"]].get(item["name"])
        if revision is None:
            states.append("missing")
        elif revision == item["revision"]:
            states.append("ok")
        else:
            states.append(_state(request["sources"][item["source"]], item))
        report("check", done, len(items))
    labelled = {(item["source"], item["name"]) for item in items}
    unreviewed = sum((index, name) not in labelled for index, names in enumerate(folders) for name in names)
    return status.ok({"states": states, "unreviewed": unreviewed})


def _frame_key(item):
    """The name without its last number, which frames of one video share. None without a number."""
    stem = os.path.splitext(item["name"])[0]
    key, count = re.subn(r"\d+(?=\D*$)", "#", stem)
    return (item["source"], key) if count else None


def assign(items, percent, seed, keep_frames=False):
    """A split for each item, or None when there are too few separate images.

    Identical images always share a split. The same items, percentages and seed give the same answer.
    """
    parent = list(range(len(items)))

    def find(index):
        while parent[index] != index:
            parent[index] = parent[parent[index]]
            index = parent[index]
        return index

    first = {}
    for index, item in enumerate(items):
        keys = [item["fingerprint"]]
        if keep_frames and _frame_key(item):
            keys.append(_frame_key(item))
        for key in keys:
            parent[find(index)] = find(first.setdefault(key, index))

    groups = {}
    for index in range(len(items)):
        groups.setdefault(find(index), []).append(index)

    def order(group):
        name = min(items[index]["fingerprint"] for index in group)
        return -len(group), hashlib.sha256(f"{seed}:{name}".encode()).hexdigest()

    used = [split for split in SPLITS if percent.get(split, 0) > 0]
    if len(groups) < len(used):
        return None
    wanted = {split: len(items) * percent[split] / 100 for split in used}
    counts = dict.fromkeys(used, 0)
    result = [None] * len(items)
    # Large groups first, so the small ones can even out the numbers.
    ordered = sorted(groups.values(), key=order)
    for position, group in enumerate(ordered):
        empty = [split for split in used if not counts[split]]
        choices = empty if len(ordered) - position <= len(empty) else used
        split = max(choices, key=lambda name: wanted[name] - counts[name])
        counts[split] += len(group)
        for index in group:
            result[index] = split
    return result


def _picture(source, name, steps, boxes):
    """The file to write: (bytes, extension, width, height, boxes, cut, dropped)."""
    from PIL import Image, ImageOps

    extension = os.path.splitext(name)[1].lower()
    if steps:
        from vision.project_preview import run_steps

        image, labels = run_steps(source, steps, [box[1:] for box in boxes])
        moved = [(box[0], place) for box, place in zip(boxes, labels.boxes())]
        kept = [[label, p["x"], p["y"], p["width"], p["height"]] for label, p in moved if p]
        cut = sum(p["clipped"] for _, p in moved if p)
    else:
        kept, cut = boxes, 0
        with Image.open(io.BytesIO(source)) as opened:
            if opened.getexif().get(274, 1) == 1:
                return source, extension, *opened.size, kept, 0, 0
            # Not every tool reads the orientation tag, and the boxes belong to the upright image.
            image = ImageOps.exif_transpose(opened)
            if image.mode not in ("L", "RGB", "RGBA"):
                image = image.convert("RGB")
    with io.BytesIO() as file:
        image.save(file, "PNG", compress_level=3, exif=b"")
        return file.getvalue(), ".png", *image.size, kept, cut, len(boxes) - len(kept)


def _verify(folder, images, writer):
    """Reads the finished folder back. Raises ValueError when anything is not as recorded."""
    from PIL import Image

    places = {}
    for image in images:
        places.setdefault(writer.image_folder(image["split"]), set()).add(image["file"])
    for place, expected in places.items():
        if set(os.listdir(os.path.join(folder, place))) != expected:
            raise ValueError(f"The images in {place} are incomplete.")
    for image in images:
        with open(os.path.join(folder, writer.image_folder(image["split"]), image["file"]), "rb") as file:
            data = file.read()
        if hashlib.sha256(data).hexdigest() != image["sha256"]:
            raise ValueError(f"{image['file']} was not written correctly.")
        with Image.open(io.BytesIO(data)) as opened:
            if opened.size != (image["width"], image["height"]):
                raise ValueError(f"{image['file']} has the wrong size.")
    writer.verify(images)


def _ignore_cancelling():
    """From publishing on, a stop must not report that nothing was saved about a folder that is there.

    Only the handlers that the export programs mark as cancelling are switched off.
    """
    for name in ("SIGTERM", "SIGINT", "SIGHUP"):
        number = getattr(signal, name, None)
        if number is not None and getattr(signal.getsignal(number), "cancels", False):
            signal.signal(number, signal.SIG_IGN)


def _publish(stage, destination, project):
    """Give the finished folder the next free version. Existing folders are never touched."""
    _ignore_cancelling()
    slug = re.sub(r"[^a-z0-9]+", "-", project.lower()).strip("-")[:60] or "dataset"
    taken = [re.fullmatch(re.escape(slug) + r"-v(\d+)", name.lower()) for name in os.listdir(destination)]
    version = max((int(match[1]) for match in taken if match), default=0) + 1
    while True:
        name = f"{slug}-v{version}"
        target = os.path.join(destination, name)
        if not os.path.lexists(target):
            os.rename(stage, target)
            return name
        version += 1


def export(request, report=_silent):
    destination, classes = request["destination"], request["classes"]
    if not os.path.isdir(destination):
        return status.missing("The export directory is no longer available.")
    if os.path.realpath(destination) != destination:
        return status.denied("The export directory changed. Confirm it again.")
    layout = request.get("format") or "yolo-detect"
    if layout not in WRITERS:
        return status.error("This export format is not known.")
    if layout == "voc-detect" and (problem := WRITERS[layout].problem(classes)):
        return status.error(problem)
    folders, failure = _folders(request["sources"], request.get("recursive"))
    if failure:
        return failure

    # Every image is read in full before anything is written, so the split is made from good images only.
    items, problems = [], []
    for done, item in enumerate(request["items"], 1):
        state = _state(request["sources"][item["source"]], item)
        (items if state == "ok" else problems).append(item if state == "ok" else (item["name"], state))
        report("check", done, len(request["items"]))
    if problems and not request["skipProblems"]:
        shown = ", ".join(f"{name} ({state})" for name, state in problems[:3])
        more = f" and {len(problems) - 3} more" if len(problems) > 3 else ""
        return status.conflict(f"Some images cannot be exported: {shown}{more}. Fix them, or choose to leave them out.")

    splits = assign(items, request["split"], request["seed"], request["keepFrames"])
    if splits is None:
        return status.error("There are too few separate images to fill every split. Review more images or remove a split.")

    stage = os.path.join(destination, f".scope-export-{uuid.uuid4().hex}")
    images = []
    counts = {split: {"images": 0, "boxes": [0] * len(classes)} for split in SPLITS if split in splits}
    try:
        writer = WRITERS[layout](stage, counts, classes)
        for index, (item, split) in enumerate(zip(items, splits), 1):
            read = project_images.run("image", request["sources"][item["source"]], "read", item["name"], item["fingerprint"])
            if read["status"] != "ok":
                raise ValueError(f"{item['name']}: {read['message']}")
            try:
                data, extension, width, height, boxes, cut, dropped = _picture(
                    base64.b64decode(read["value"]["base64"]), item["name"], request["steps"], item["boxes"])
            except Exception as error:
                if not hasattr(error, "step"):
                    raise
                return {**status.error(f"{item['name']}: {error}"), "step": error.step}
            stem = re.sub(r"[^A-Za-z0-9_-]+", "_", os.path.splitext(item["name"])[0])[:60]
            name = f"{index:06d}_{stem}"
            with open(os.path.join(stage, writer.image_folder(split), name + extension), "wb") as file:
                file.write(data)
            writer.add(split, name + extension, width, height, data, boxes)
            counts[split]["images"] += 1
            for box in boxes:
                counts[split]["boxes"][box[0]] += 1
            images.append({
                "file": name + extension, "split": split, "width": width, "height": height,
                "sha256": hashlib.sha256(data).hexdigest(),
                "boxes": len(boxes), "cutBoxes": cut, "droppedBoxes": dropped,
                # Folder names only: a dataset may be shared, and full paths name the user.
                "source": {"folder": os.path.basename(request["sources"][item["source"]]), "name": item["name"],
                           "fingerprint": item["fingerprint"]},
            })
            report("write", index, len(items))

        writer.finish()
        manifest = {
            "manifestVersion": 1,
            "format": layout,
            "createdAt": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
            "project": request["project"], "classes": classes,
            "annotationRevision": request["annotationRevision"], "recipe": request["recipe"],
            "split": request["split"], "seed": request["seed"], "keepFrames": request["keepFrames"],
            "counts": counts, "leftOut": [{"name": name, "reason": state} for name, state in problems],
            "images": images,
        }
        with open(os.path.join(stage, "manifest.json"), "w", encoding="utf-8") as file:
            json.dump(manifest, file, indent=2, ensure_ascii=False)
        _verify(stage, images, writer)
        name = _publish(stage, destination, request["project"]["name"])
    except ValueError as error:
        return status.error(str(error))
    finally:
        # Gone already after publishing. Anything still here is unfinished.
        shutil.rmtree(stage, ignore_errors=True)
    return status.ok({
        "name": name, "path": os.path.join(destination, name), "counts": counts, "leftOut": len(problems),
        "cutBoxes": sum(image["cutBoxes"] for image in images),
        "droppedBoxes": sum(image["droppedBoxes"] for image in images),
    })
