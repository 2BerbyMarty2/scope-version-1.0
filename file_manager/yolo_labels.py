"""Validated YOLO detection label scanner & reader for managed datasets (Plan 17.2).

Accompanying files in an imported dataset are treated as inert until the user explicitly
previews class mappings and applies them here. Never executes code or uses unsafe YAML loaders.
"""

import json
import math
import os
import re
import sys

from . import project_images, status

IMAGES = {"png", "jpg", "jpeg", "webp"}
IGNORE_TXT = {"classes.txt", "readme.txt", "license.txt", "train.txt", "val.txt", "test.txt", "notes.txt"}


def _parse_class_names(files_root, rel_paths):
    """Best-effort safe plain-text parsing of classes.txt or data.yaml `names:`."""
    names = {}
    # 1. Look for classes.txt
    for rel in rel_paths:
        if os.path.basename(rel).lower() == "classes.txt":
            full = os.path.join(files_root, *rel.split("/"))
            try:
                with open(full, encoding="utf-8", errors="replace") as f:
                    for idx, line in enumerate(f.read().splitlines()):
                        text = line.strip()
                        if text:
                            names[idx] = text[:60]
                if names:
                    return names
            except OSError:
                pass
    # 2. Look for data.yaml / dataset.yaml (strict line-based subset, never yaml.load)
    for rel in rel_paths:
        base = os.path.basename(rel).lower()
        if base in ("data.yaml", "dataset.yaml", "data.yml"):
            full = os.path.join(files_root, *rel.split("/"))
            try:
                with open(full, encoding="utf-8", errors="replace") as f:
                    lines = f.read().splitlines()
                in_names = False
                list_idx = 0
                for raw in lines:
                    stripped = raw.strip()
                    if not stripped or stripped.startswith("#"):
                        continue
                    if re.match(r"^names\s*:\s*\[", stripped):
                        inner = stripped[stripped.index("[") + 1 : stripped.rfind("]")]
                        for i, part in enumerate(inner.split(",")):
                            cleaned = part.strip().strip('"').strip("'").strip()
                            if cleaned:
                                names[i] = cleaned[:60]
                        if names:
                            return names
                    elif re.match(r"^names\s*:\s*$", stripped):
                        in_names = True
                        continue
                    elif in_names:
                        if not raw.startswith((" ", "\t")):
                            in_names = False
                            continue
                        m_map = re.match(r"^(\d+)\s*:\s*(.+)$", stripped)
                        m_list = re.match(r"^-\s+(.+)$", stripped)
                        if m_map:
                            val = m_map.group(2).strip().strip('"').strip("'").strip()
                            if val:
                                names[int(m_map.group(1))] = val[:60]
                        elif m_list:
                            val = m_list.group(1).strip().strip('"').strip("'").strip()
                            if val:
                                names[list_idx] = val[:60]
                                list_idx += 1
                if names:
                    return names
            except OSError:
                pass
    return names


def _match_image(txt_rel, images_by_dir_stem, images_by_stem):
    """Matches a YOLO .txt label path to its corresponding image relative path."""
    dir_part = os.path.dirname(txt_rel)
    stem = os.path.splitext(os.path.basename(txt_rel))[0]
    stem_key = stem.casefold()

    # 1. Exact same folder
    direct = images_by_dir_stem.get((dir_part.casefold(), stem_key))
    if direct:
        return direct

    # 2. Mirror "labels" folder segment -> "images"
    parts = dir_part.split("/") if dir_part else []
    for i, part in enumerate(parts):
        if part.lower() == "labels":
            mirrored = "/".join([*parts[:i], "images", *parts[i + 1 :]])
            found = images_by_dir_stem.get((mirrored.casefold(), stem_key))
            if found:
                return found

    # 3. Unique stem fallback across dataset
    candidates = images_by_stem.get(stem_key, [])
    if len(candidates) == 1:
        return candidates[0]
    return None


def _parse_yolo_file(full_path):
    """Returns (boxes, error_reason). Each box is (class_idx, x, y, w, h) top-left fractions."""
    try:
        if os.path.getsize(full_path) > 2 * 1024 * 1024:
            return None, "Label file exceeds 2 MiB."
        with open(full_path, encoding="utf-8") as f:
            lines = f.read().splitlines()
    except (OSError, UnicodeDecodeError):
        return None, "File is not valid UTF-8 text."

    boxes = []
    for line_no, raw in enumerate(lines, 1):
        text = raw.strip()
        if not text:
            continue
        parts = text.split()
        if len(parts) != 5:
            return None, f"Line {line_no}: expected 5 values (class cx cy w h)."
        try:
            cls_idx = int(parts[0])
            cx, cy, bw, bh = (float(v) for v in parts[1:])
        except ValueError:
            return None, f"Line {line_no}: values must be numbers."
        if cls_idx < 0 or cls_idx > 10_000:
            return None, f"Line {line_no}: class index {cls_idx} is out of range."
        if not all(math.isfinite(v) for v in (cx, cy, bw, bh)):
            return None, f"Line {line_no}: coordinates must be finite."
        if bw <= 0 or bh <= 0 or bw > 1.0001 or bh > 1.0001 or cx < -0.0001 or cx > 1.0001 or cy < -0.0001 or cy > 1.0001:
            return None, f"Line {line_no}: normalized coordinates out of bounds."
        x1 = max(0.0, min(1.0, cx - bw / 2.0))
        y1 = max(0.0, min(1.0, cy - bh / 2.0))
        x2 = max(0.0, min(1.0, cx + bw / 2.0))
        y2 = max(0.0, min(1.0, cy + bh / 2.0))
        w = x2 - x1
        h = y2 - y1
        if w <= 1e-6 or h <= 1e-6:
            return None, f"Line {line_no}: box is empty after clamping."
        boxes.append((cls_idx, round(x1, 6), round(y1, 6), round(w, 6), round(h, 6)))
    return boxes, None


def scan_labels(files_root, rel_paths, include_boxes=False):
    real_root = os.path.realpath(files_root)
    if not os.path.isdir(real_root):
        return status.missing("Dataset files folder is missing.")

    images = [p for p in rel_paths if p.rsplit(".", 1)[-1].lower() in IMAGES]
    txt_files = [p for p in rel_paths if p.lower().endswith(".txt")]

    images_by_dir_stem = {}
    images_by_stem = {}
    for img in images:
        d = os.path.dirname(img).casefold()
        s = os.path.splitext(os.path.basename(img))[0].casefold()
        images_by_dir_stem[(d, s)] = img
        images_by_stem.setdefault(s, []).append(img)

    suggested = _parse_class_names(real_root, rel_paths)
    matched = {}
    unmatched = []
    invalid = []
    class_box_counts = {}
    class_img_sets = {}
    empty_files = 0

    for rel in txt_files:
        base = os.path.basename(rel).lower()
        img = _match_image(rel, images_by_dir_stem, images_by_stem)
        if not img:
            if base not in IGNORE_TXT:
                unmatched.append(rel)
            continue
        if img in matched:
            invalid.append({"path": rel, "reason": f"Multiple label files match {img}."})
            continue
        full = os.path.join(real_root, *rel.split("/"))
        boxes, error = _parse_yolo_file(full)
        if error is not None:
            invalid.append({"path": rel, "reason": error})
            continue
        if not boxes:
            empty_files += 1
        for cls_idx, *_ in boxes:
            class_box_counts[cls_idx] = class_box_counts.get(cls_idx, 0) + 1
            class_img_sets.setdefault(cls_idx, set()).add(img)
        matched[img] = boxes

    discovered = [
        {
            "index": idx,
            "suggestedName": suggested.get(idx, f"class_{idx}"),
            "boxCount": class_box_counts[idx],
            "imageCount": len(class_img_sets[idx]),
        }
        for idx in sorted(class_box_counts)
    ]

    result = {
        "matchedImages": len(matched),
        "emptyLabelFiles": empty_files,
        "totalBoxes": sum(class_box_counts.values()),
        "unmatchedLabelFiles": unmatched[:100],
        "invalidFiles": invalid[:100],
        "discoveredClasses": discovered,
    }

    if include_boxes:
        entries = []
        for img_rel, boxes in sorted(matched.items()):
            inspected = project_images.run("inspect", real_root, "read", img_rel)
            if inspected["status"] != "ok":
                continue
            val = inspected["value"]
            entries.append({
                "relPath": img_rel,
                "fingerprint": val["fingerprint"],
                "width": val["width"],
                "height": val["height"],
                "sourceRevision": val["sourceRevision"],
                "boxes": boxes,
            })
        result["entries"] = entries

    return status.ok(result)


def main():
    operation, files_root = sys.argv[1:3]
    payload = json.load(sys.stdin)
    rel_paths = payload.get("files", [])
    if operation == "preview":
        result = scan_labels(files_root, rel_paths, include_boxes=False)
    elif operation == "extract":
        result = scan_labels(files_root, rel_paths, include_boxes=True)
    else:
        raise ValueError("Unknown yolo_labels operation")
    print(json.dumps(result))


if __name__ == "__main__":
    main()
