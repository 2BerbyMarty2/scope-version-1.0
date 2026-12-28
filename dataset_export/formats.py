"""The layouts a dataset can be written in.

A writer says where each image goes, writes the labels, and reads its own files back. Everything else
(checking, splitting, preprocessing, staging and publishing) is shared and lives in dataset.py.
Boxes arrive as [class, x, y, width, height] fractions of the image, measured from its top left corner.
"""

import io
import json
import os
import re
from xml.etree import ElementTree


def clip(x, y, width, height):
    """The box's left, top, right and bottom, as fractions, cut to the image."""
    return max(0.0, x), max(0.0, y), min(1.0, x + width), min(1.0, y + height)


def yolo_row(label, x, y, width, height):
    """Top-left fractions to YOLO's centre, width and height. The box is cut to the image."""
    x, y, x2, y2 = clip(x, y, width, height)
    return f"{label} {(x + x2) / 2:.6f} {(y + y2) / 2:.6f} {x2 - x:.6f} {y2 - y:.6f}"


def _write(path, text):
    with open(path, "w", encoding="utf-8", newline="\n") as file:
        file.write(text)


def _read(path):
    with open(path, encoding="utf-8") as file:
        return file.read()


def _holds(folder, names, what):
    """Raises ValueError unless the folder holds exactly these files."""
    found = os.listdir(folder) if os.path.isdir(folder) else []
    if sorted(found) != sorted(names):
        raise ValueError(f"The {what} are incomplete.")


def _bad_box(image):
    return ValueError(f"{image['source']['name']} has a box that is too small or outside the image.")


def _stem(name):
    return os.path.splitext(name)[0]


class Writer:
    def __init__(self, stage, splits, classes):
        self.stage, self.splits, self.classes = stage, list(splits), [entry["name"] for entry in classes]
        self.added = {}  # file name -> the boxes written for it, compared with what is read back
        for folder in self.folders():
            os.makedirs(os.path.join(stage, folder), exist_ok=True)

    def path(self, *parts):
        return os.path.join(self.stage, *parts)


class Yolo(Writer):
    def folders(self):
        return [f"{kind}/{split}" for kind in ("images", "labels") for split in self.splits]

    def image_folder(self, split):
        return f"images/{split}"

    def add(self, split, name, width, height, data, boxes):
        rows = [yolo_row(*box) for box in boxes]
        _write(self.path("labels", split, _stem(name) + ".txt"), "".join(row + "\n" for row in rows))
        self.added[name] = rows

    def finish(self):
        # Without `path`, Ultralytics looks beside this file, so the folder can be moved.
        # A JSON string is also a valid quoted YAML string.
        lines = [f"{split}: images/{split}" for split in self.splits]
        lines += ["names:"] + [f"  {index}: {json.dumps(name)}" for index, name in enumerate(self.classes)]
        _write(self.path("data.yaml"), "\n".join(lines) + "\n")

    def verify(self, images):
        for split in self.splits:
            inside = [image for image in images if image["split"] == split]
            _holds(self.path("labels", split), [_stem(image["file"]) + ".txt" for image in inside], f"{split} labels")
            for image in inside:
                rows = _read(self.path("labels", split, _stem(image["file"]) + ".txt")).splitlines()
                if len(rows) != image["boxes"] or rows != self.added[image["file"]]:
                    raise ValueError(f"The labels of {image['file']} are incomplete.")
                for row in rows:
                    label, x, y, width, height = row.split()
                    x, y, width, height = map(float, (x, y, width, height))
                    if not (0 <= int(label) < len(self.classes) and width > 0 and height > 0 and
                            x - width / 2 >= -2e-6 and y - height / 2 >= -2e-6 and
                            x + width / 2 <= 1 + 2e-6 and y + height / 2 <= 1 + 2e-6):
                        raise _bad_box(image)


class Coco(Writer):
    """Pixel [x, y, width, height] from the top left corner. Ids start at 1; a category is its class + 1."""

    def __init__(self, *args):
        super().__init__(*args)
        self.categories = [{"id": index, "name": name} for index, name in enumerate(self.classes, 1)]
        self.files = {split: {"images": [], "annotations": [], "categories": self.categories} for split in self.splits}
        self.images = self.annotations = 0

    def folders(self):
        return [f"images/{split}" for split in self.splits] + ["annotations"]

    def image_folder(self, split):
        return f"images/{split}"

    def add(self, split, name, width, height, data, boxes):
        self.images += 1
        self.files[split]["images"].append({"id": self.images, "file_name": name, "width": width, "height": height})
        written = []
        for label, *box in boxes:
            x1, y1, x2, y2 = clip(*box)
            left, top = round(x1 * width, 2), round(y1 * height, 2)
            place = [left, top, round(round(x2 * width, 2) - left, 2), round(round(y2 * height, 2) - top, 2)]
            self.annotations += 1
            self.files[split]["annotations"].append({
                "id": self.annotations, "image_id": self.images, "category_id": label + 1,
                "bbox": place, "area": round(place[2] * place[3], 4), "iscrowd": 0,
            })
            written.append((label + 1, place))
        self.added[name] = written

    def finish(self):
        for split, content in self.files.items():
            _write(self.path("annotations", f"instances_{split}.json"), json.dumps(content, ensure_ascii=False))

    def verify(self, images):
        _holds(self.path("annotations"), [f"instances_{split}.json" for split in self.splits], "annotations")
        image_ids, annotation_ids = [], []
        for split in self.splits:
            content = json.loads(_read(self.path("annotations", f"instances_{split}.json")))
            if content["categories"] != self.categories:
                raise ValueError(f"The {split} categories were not written correctly.")
            inside = {image["file"]: image for image in images if image["split"] == split}
            listed = {entry["id"]: entry for entry in content["images"]}
            if (len(listed) != len(content["images"]) or
                    sorted(entry["file_name"] for entry in listed.values()) != sorted(inside)):
                raise ValueError(f"The {split} annotations don't list every image.")
            found = {key: [] for key in listed}
            for entry in content["annotations"]:
                if entry["image_id"] not in found:
                    raise ValueError(f"The {split} annotations name an image that isn't there.")
                found[entry["image_id"]].append(entry)
                annotation_ids.append(entry["id"])
            for key, entry in listed.items():
                image_ids.append(key)
                image = inside[entry["file_name"]]
                if (entry["width"], entry["height"]) != (image["width"], image["height"]):
                    raise ValueError(f"{image['file']} has the wrong size in the annotations.")
                written = [(one["category_id"], one["bbox"]) for one in found[key]]
                if len(written) != image["boxes"] or written != self.added[image["file"]]:
                    raise ValueError(f"The annotations of {image['file']} are incomplete.")
                for one in found[key]:
                    x, y, width, height = one["bbox"]
                    if not (1 <= one["category_id"] <= len(self.classes) and width > 0 and height > 0 and
                            x >= 0 and y >= 0 and x + width <= image["width"] + 0.01 and
                            y + height <= image["height"] + 0.01 and one["iscrowd"] == 0 and
                            abs(one["area"] - width * height) < 0.001):
                        raise _bad_box(image)
        for ids in (image_ids, annotation_ids):
            if len(set(ids)) != len(ids) or any(key < 1 for key in ids):
                raise ValueError("The annotation ids are not unique.")


# Characters XML can't hold, or would change when read back.
_NOT_XML = re.compile("[\x00-\x1f\ud800-\udfff\ufffe\uffff]")


class Voc(Writer):
    """Whole pixels, as the box's left, top, right and bottom edges counted from 0.

    Every image is in JPEGImages/ whatever its type; <filename> has the full name.
    """

    def __init__(self, stage, splits, classes):
        super().__init__(stage, splits, classes)
        self.sets = {split: [] for split in self.splits}

    @staticmethod
    def problem(classes):
        bad = next((entry["name"] for entry in classes if _NOT_XML.search(entry["name"])), None)
        if bad is not None:
            return f"The class name {bad!r} can't be written to XML. Rename the class."

    def folders(self):
        return ["JPEGImages", "Annotations", "ImageSets/Main"]

    def image_folder(self, split):
        return "JPEGImages"

    def add(self, split, name, width, height, data, boxes):
        root = ElementTree.Element("annotation")

        def child(parent, tag, text=None):
            element = ElementTree.SubElement(parent, tag)
            element.text = None if text is None else str(text)
            return element

        child(root, "folder", "JPEGImages")
        child(root, "filename", name)
        size = child(root, "size")
        child(size, "width", width)
        child(size, "height", height)
        child(size, "depth", _depth(data))
        child(root, "segmented", 0)
        written = []
        for label, *box in boxes:
            x1, y1, x2, y2 = clip(*box)
            # A box thinner than a pixel still gets one.
            left, top = min(round(x1 * width), width - 1), min(round(y1 * height), height - 1)
            place = (left, top, max(round(x2 * width), left + 1), max(round(y2 * height), top + 1))
            entry = child(root, "object")
            child(entry, "name", self.classes[label])
            child(entry, "pose", "Unspecified")
            child(entry, "truncated", 0)
            child(entry, "difficult", 0)
            bndbox = child(entry, "bndbox")
            for tag, value in zip(("xmin", "ymin", "xmax", "ymax"), place):
                child(bndbox, tag, value)
            written.append((self.classes[label], place))
        ElementTree.indent(root)
        ElementTree.ElementTree(root).write(self.path("Annotations", _stem(name) + ".xml"), encoding="utf-8")
        self.sets[split].append(_stem(name))
        self.added[name] = written

    def finish(self):
        for split, stems in self.sets.items():
            _write(self.path("ImageSets", "Main", f"{split}.txt"), "".join(stem + "\n" for stem in stems))

    def verify(self, images):
        _holds(self.path("Annotations"), [_stem(image["file"]) + ".xml" for image in images], "annotations")
        _holds(self.path("ImageSets", "Main"), [f"{split}.txt" for split in self.splits], "image sets")
        for split in self.splits:
            stems = _read(self.path("ImageSets", "Main", f"{split}.txt")).splitlines()
            if sorted(stems) != sorted(_stem(image["file"]) for image in images if image["split"] == split):
                raise ValueError(f"The {split} image set is incomplete.")
        for image in images:
            try:
                root = ElementTree.parse(self.path("Annotations", _stem(image["file"]) + ".xml")).getroot()
            except ElementTree.ParseError:
                raise ValueError(f"The annotation of {image['file']} is not valid XML.") from None
            size = (int(root.findtext("size/width")), int(root.findtext("size/height")))
            if root.findtext("filename") != image["file"] or size != (image["width"], image["height"]):
                raise ValueError(f"The annotation of {image['file']} does not match the image.")
            written = [
                (entry.findtext("name") or "",
                 tuple(int(entry.findtext(f"bndbox/{tag}")) for tag in ("xmin", "ymin", "xmax", "ymax")))
                for entry in root.findall("object")
            ]
            if len(written) != image["boxes"] or written != self.added[image["file"]]:
                raise ValueError(f"The annotation of {image['file']} is incomplete.")
            for _, (left, top, right, bottom) in written:
                if not (0 <= left < right <= image["width"] and 0 <= top < bottom <= image["height"]):
                    raise _bad_box(image)


def _depth(data):
    """The number of colour channels of an encoded image."""
    from PIL import Image

    with Image.open(io.BytesIO(data)) as opened:
        return 3 if opened.mode == "P" else len(opened.getbands())


WRITERS = {"yolo-detect": Yolo, "coco-detect": Coco, "voc-detect": Voc}
