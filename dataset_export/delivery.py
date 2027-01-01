"""Previews and writes named image/label delivery folders and ZIP archives (Plan 18.3).

Supports:
- content: "both" (reviewed images + YOLO labels), "images" (all selected images, no review/classes needed),
  or "labels" (YOLO labels only for reviewed images, recording exact filenames and dimensions).
- layout: "flat" or "by-folder".
- pattern: supports {stem}, {folder}, {index}, {index:04}.
- target: "folder" (staged, verified, atomically published to <slug>-vN without overwriting) or
  "zip" (staged, verified, packed into a deterministic ZIP with identical paths and contents).
"""

import base64
import datetime
import hashlib
import io
import json
import os
import re
import shutil
import unicodedata
import uuid
import zipfile

from file_manager import project_images, status

from .dataset import _folders, _ignore_cancelling, _picture, _publish, _silent, _state
from .formats import yolo_row

WINDOWS_RESERVED = {
    "con", "prn", "aux", "nul",
    "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9",
    "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
}
FORBIDDEN_CHARS = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
TOKEN_RE = re.compile(r"\{([^}]*)\}")
INDEX_PAD_RE = re.compile(r"^index:0?([1-8])$")


def _case_key(value):
    return unicodedata.normalize("NFC", value).casefold()


def _sanitize_folder(name):
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", name.strip()).strip(".")
    if not cleaned or cleaned.lower() in WINDOWS_RESERVED:
        return "folder"
    return cleaned[:80]


def _validate_folder_name(folder_name):
    trimmed = (folder_name or "").strip()
    if not trimmed:
        return "Give the output folder a name."
    if len(trimmed) > 60:
        return "Output folder name must be 60 characters or fewer."
    if trimmed in (".", "..") or ".." in trimmed:
        return 'Output folder name cannot contain "..".'
    if FORBIDDEN_CHARS.search(trimmed):
        return "Output folder name contains characters that cannot be used in a folder name."
    if trimmed.endswith(".") or trimmed.endswith(" "):
        return "Output folder name cannot end with a dot or space."
    if trimmed.lower() in WINDOWS_RESERVED:
        return f'"{trimmed}" is a reserved name on Windows. Choose another folder name.'
    return None


def _validate_pattern(pattern):
    trimmed = (pattern or "").strip()
    if not trimmed:
        return "Enter a filename pattern, such as {stem} or leaf_{index:04}."
    if len(trimmed) > 120:
        return "Filename pattern must be 120 characters or fewer."
    if "/" in trimmed or "\\" in trimmed or ".." in trimmed:
        return 'Filename pattern cannot contain slashes or "..".'
    stripped = re.sub(r"\{index:\d+\}", "", trimmed)
    if FORBIDDEN_CHARS.search(stripped):
        return "Filename pattern contains characters that cannot be used in filenames."
    depth = 0
    for ch in trimmed:
        if ch == "{":
            depth += 1
            if depth > 1:
                return "Nested braces are not allowed in the filename pattern."
        elif ch == "}":
            depth -= 1
            if depth < 0:
                return 'Unmatched "}" in the filename pattern.'
    if depth != 0:
        return 'Unclosed "{" in the filename pattern.'
    for match in TOKEN_RE.finditer(trimmed):
        token = match.group(1)
        if token in ("stem", "folder", "index") or INDEX_PAD_RE.match(token):
            continue
        return f'Unknown token "{{{token}}}". Use {{stem}}, {{folder}}, {{index}} or {{index:04}}.'
    return None


def _validate_stem(stem):
    if not stem:
        return "Filename is empty."
    if stem in (".", "..") or ".." in stem:
        return 'Filename cannot contain "..".'
    if FORBIDDEN_CHARS.search(stem):
        return "Filename contains invalid characters."
    if stem.startswith(" ") or stem.endswith(" ") or stem.endswith("."):
        return "Filename cannot start with a space or end with a dot or space."
    if stem.lower() in WINDOWS_RESERVED:
        return f'"{stem}" is a reserved filename.'
    if len(stem.encode("utf-8")) > 200:
        return "Filename is too long."
    return None


def _expand_pattern(pattern, stem, folder, index, padding):
    def replace(match):
        token = match.group(1)
        if token == "stem":
            return stem
        if token == "folder":
            return _sanitize_folder(folder)
        if token == "index":
            return str(index).zfill(padding)
        padded = INDEX_PAD_RE.match(token)
        if padded:
            return str(index).zfill(int(padded.group(1)))
        return ""

    return TOKEN_RE.sub(replace, pattern.strip())


def _sort_key(folder_name, source_id, name):
    rel = f"{folder_name}/{name}"
    return (_case_key(rel), rel, f"{source_id}:{name}")


def _output_extension(root, name, steps):
    """Determine the extension that _picture will produce without encoding the whole file."""
    if steps:
        return ".png"
    from PIL import Image

    full = os.path.join(root, name)
    try:
        with Image.open(full) as opened:
            if opened.getexif().get(274, 1) != 1:
                return ".png"
    except Exception:
        pass
    return os.path.splitext(name)[1].lower() or ".png"


def _geometry_preview(width, height, steps, boxes):
    """Fast geometry & box tracking using the real ImageProcessor + LabelTracker on a minimal array."""
    if not steps:
        return width, height, boxes, 0, 0
    import numpy as np
    from vision import ImageProcessor
    from vision.labels import LabelTracker, _MOVES

    # Filter to geometry-only steps if all steps are known; otherwise run full steps on a tiny dummy.
    geom_steps = []
    for step in steps:
        op = step[0] if isinstance(step, (list, tuple)) else step.get("op", "")
        if str(op).lower().strip() in _MOVES:
            geom_steps.append(step)
    if not geom_steps:
        return width, height, boxes, 0, 0

    current = ImageProcessor(np.zeros((height, width), dtype=np.uint8))
    tracker = LabelTracker([box[1:] for box in boxes], width, height)
    for position, step in enumerate(geom_steps):
        before = current
        current = before.apply_pipeline([step])
        tracker.follow(before, step, current)
    moved = [(box[0], place) for box, place in zip(boxes, tracker.boxes())]
    kept = [[label, p["x"], p["y"], p["width"], p["height"]] for label, p in moved if p]
    cut = sum(1 for _, p in moved if p and p["clipped"])
    dropped = len(boxes) - len(kept)
    return current.width, current.height, kept, cut, dropped


def _estimate_image_bytes(root, name, steps, out_w, out_h):
    try:
        raw_size = os.path.getsize(os.path.join(root, name))
    except OSError:
        raw_size = 0
    if not steps:
        return raw_size
    # Conservative estimate for PNG output.
    return max(raw_size, int(out_w * out_h * 1.2))


def delivery_preview(request, report=_silent):
    sources = request["sources"]
    source_ids = request["sourceIds"]
    content = request["content"]
    steps = request.get("steps") or []
    folder_name = request.get("folderName", "")
    layout = request.get("layout", "flat")
    pattern = request.get("pattern", "{stem}")
    start_index = int(request.get("startIndex", 1))
    padding = int(request.get("padding", 4))
    classes = request.get("classes") or []

    folders, failure = _folders(sources, request.get("recursive"))
    if failure:
        return failure

    folder_error = _validate_folder_name(folder_name)
    pattern_error = _validate_pattern(pattern)
    folder_basenames = [os.path.basename(root) for root in sources]

    # Index reviewed items by (source_idx, name)
    reviewed_by_key = {(item["source"], item["name"]): item for item in request.get("items", [])}
    invalid_items = request.get("invalid", [])

    problems = [
        {
            "directory": source_ids[item["source"]],
            "sourceFolder": folder_basenames[item["source"]],
            "name": item["name"],
            "reason": "invalid",
        }
        for item in invalid_items
    ]
    invalid_keys = {(item["source"], item["name"]) for item in invalid_items}

    candidates = []
    unreviewed_count = 0

    if content == "images":
        # Image-only delivery includes all images in selected folders, without requiring reviews or classes.
        for source_idx, files in enumerate(folders):
            for name in files:
                candidates.append({
                    "source": source_idx,
                    "directory": source_ids[source_idx],
                    "folder": folder_basenames[source_idx],
                    "name": name,
                    "reviewed": (source_idx, name) in reviewed_by_key,
                    "item": reviewed_by_key.get((source_idx, name)),
                })
    else:
        # Paired or labels-only delivery includes reviewed images (including confirmed empty).
        for item in request.get("items", []):
            source_idx = item["source"]
            candidates.append({
                "source": source_idx,
                "directory": source_ids[source_idx],
                "folder": folder_basenames[source_idx],
                "name": item["name"],
                "reviewed": True,
                "item": item,
            })
        labelled_keys = set(reviewed_by_key.keys()) | invalid_keys
        unreviewed_count = sum(
            (source_idx, name) not in labelled_keys
            for source_idx, names in enumerate(folders)
            for name in names
        )

    candidates.sort(key=lambda c: _sort_key(c["folder"], c["directory"], c["name"]))

    good = []
    for done, cand in enumerate(candidates, 1):
        source_idx = cand["source"]
        root = sources[source_idx]
        name = cand["name"]
        item = cand["item"]
        if content == "images":
            inspected = project_images.run("inspect", root, "read", name)
            if inspected["status"] != "ok":
                reason = {"missing": "missing", "conflict": "changed"}.get(inspected["status"], "unreadable")
                problems.append({
                    "directory": cand["directory"],
                    "sourceFolder": cand["folder"],
                    "name": name,
                    "reason": reason,
                })
            else:
                val = inspected["value"]
                good.append({
                    **cand,
                    "fingerprint": val["fingerprint"],
                    "width": val["width"],
                    "height": val["height"],
                    "boxes": item["boxes"] if item else [],
                })
        else:
            revision = folders[source_idx].get(name)
            if revision is None:
                state = "missing"
            else:
                inspected = project_images.run("inspect", root, "read", name, item["fingerprint"])
                state = {"ok": "ok", "missing": "missing", "conflict": "changed"}.get(inspected["status"], "unreadable")
                if state == "ok":
                    val = inspected["value"]
                    good.append({
                        **cand,
                        "fingerprint": item["fingerprint"],
                        "width": val["width"],
                        "height": val["height"],
                        "boxes": item["boxes"],
                    })
            if revision is None or state != "ok":
                problems.append({
                    "directory": cand["directory"],
                    "sourceFolder": cand["folder"],
                    "name": name,
                    "reason": state,
                })
        report("check", done, len(candidates))

    seen_by_subdir = {}
    collisions = []
    entries = []
    affected_images = []
    class_box_counts = [0] * len(classes)
    class_img_counts = [0] * len(classes)
    total_cut = 0
    total_dropped = 0
    estimated_bytes = 0
    labeled_count = 0
    empty_count = 0

    for idx, entry in enumerate(good):
        root = sources[entry["source"]]
        name = entry["name"]
        nested_dir = os.path.dirname(name)
        folder = f"{entry['folder']}_{nested_dir.replace('/', '_')}" if nested_dir else entry["folder"]
        orig_stem = os.path.splitext(os.path.basename(name))[0]
        subdir = _sanitize_folder(folder) if layout == "by-folder" else ""
        seq = start_index + idx
        stem = orig_stem if pattern_error else _expand_pattern(pattern, orig_stem, folder, seq, padding)
        item_error = None if pattern_error else _validate_stem(stem)
        rel_prefix = f"{subdir}/" if subdir else ""
        key = _case_key(f"{rel_prefix}{stem}")
        if not item_error:
            existing = seen_by_subdir.get(key)
            if existing is not None:
                item_error = f"Conflicts with {existing} (duplicate or case-insensitive stem)."
                collisions.append(f"{rel_prefix}{stem}")
            else:
                seen_by_subdir[key] = f"{folder}/{name}"

        ext = _output_extension(root, name, steps)
        out_w, out_h, kept_boxes, cut, dropped = _geometry_preview(
            entry["width"], entry["height"], steps, entry["boxes"]
        )
        total_cut += cut
        total_dropped += dropped
        if (cut or dropped) and content != "images":
            affected_images.append({
                "directory": entry["directory"],
                "sourceFolder": folder,
                "name": name,
                "cutBoxes": cut,
                "droppedBoxes": dropped,
            })

        if content != "images":
            if kept_boxes:
                labeled_count += 1
                seen_classes = set()
                for box in kept_boxes:
                    cls_idx = box[0]
                    if 0 <= cls_idx < len(classes):
                        class_box_counts[cls_idx] += 1
                        seen_classes.add(cls_idx)
                for cls_idx in seen_classes:
                    class_img_counts[cls_idx] += 1
            else:
                empty_count += 1

        img_bytes = _estimate_image_bytes(root, name, steps, out_w, out_h) if content != "labels" else 0
        lbl_bytes = len(kept_boxes) * 42 if content != "images" else 0
        item_bytes = img_bytes + lbl_bytes
        estimated_bytes += item_bytes

        entries.append({
            "directory": entry["directory"],
            "sourceFolder": folder,
            "sourceName": name,
            "fingerprint": entry["fingerprint"],
            "width": entry["width"],
            "height": entry["height"],
            "outWidth": out_w,
            "outHeight": out_h,
            "outStem": stem,
            "outSubdir": subdir,
            "outImagePath": f"images/{rel_prefix}{stem}{ext}" if content != "labels" else None,
            "outLabelPath": f"labels/{rel_prefix}{stem}.txt" if content != "images" else None,
            "reviewed": entry["reviewed"],
            "boxCount": len(kept_boxes),
            "cutBoxes": cut,
            "droppedBoxes": dropped,
            "estimatedBytes": item_bytes,
            **({"error": item_error} if item_error else {}),
        })

    # Add manifest & classes overhead.
    estimated_bytes += 4096 + len(entries) * 240
    valid = (
        folder_error is None
        and pattern_error is None
        and len(collisions) == 0
        and all("error" not in e for e in entries)
        and len(entries) > 0
    )

    return status.ok({
        "folderName": folder_name.strip(),
        **({"folderError": folder_error} if folder_error else {}),
        **({"patternError": pattern_error} if pattern_error else {}),
        "items": entries,
        "problems": problems[:100],
        "problemCount": len(problems),
        "includedCount": len(entries),
        "labeledCount": labeled_count,
        "emptyCount": empty_count,
        "unreviewedCount": unreviewed_count,
        "cutBoxes": total_cut,
        "droppedBoxes": total_dropped,
        "affectedImages": affected_images[:100],
        "estimatedBytes": estimated_bytes,
        "classes": [
            {
                "id": cls["id"],
                "name": cls["name"],
                "color": cls.get("color", "#00805a"),
                "boxes": class_box_counts[i],
                "images": class_img_counts[i],
            }
            for i, cls in enumerate(classes)
        ],
        "collisions": collisions[:50],
        "valid": valid,
    })


def _verify_delivery(stage, content, written_items, classes):
    """Reads every staged image and label back to verify integrity and pairing."""
    from PIL import Image

    if not os.path.isfile(os.path.join(stage, "manifest.json")):
        raise ValueError("manifest.json is missing from the output.")
    if content != "images":
        classes_path = os.path.join(stage, "classes.txt")
        if not os.path.isfile(classes_path):
            raise ValueError("classes.txt is missing from the output.")
        with open(classes_path, encoding="utf-8") as f:
            found_classes = f.read().splitlines()
        if found_classes != [c["name"] for c in classes]:
            raise ValueError("classes.txt does not match the project class order.")

    for item in written_items:
        if content != "labels":
            img_file = os.path.join(stage, item["image"]["file"])
            with open(img_file, "rb") as f:
                data = f.read()
            if hashlib.sha256(data).hexdigest() != item["image"]["sha256"]:
                raise ValueError(f"{item['image']['file']} was not written correctly.")
            with Image.open(io.BytesIO(data)) as opened:
                if opened.size != (item["image"]["width"], item["image"]["height"]):
                    raise ValueError(f"{item['image']['file']} has the wrong size.")
        if content != "images":
            lbl_file = os.path.join(stage, item["label"]["file"])
            with open(lbl_file, encoding="utf-8") as f:
                rows = f.read().splitlines()
            if rows != item["_expectedRows"]:
                raise ValueError(f"{item['label']['file']} was not written correctly.")
            for row in rows:
                cls_s, x_s, y_s, w_s, h_s = row.split()
                cls_i = int(cls_s)
                x, y, w, h = map(float, (x_s, y_s, w_s, h_s))
                if not (
                    0 <= cls_i < len(classes)
                    and w > 0 and h > 0
                    and x - w / 2 >= -2e-6 and y - h / 2 >= -2e-6
                    and x + w / 2 <= 1 + 2e-6 and y + h / 2 <= 1 + 2e-6
                ):
                    raise ValueError(f"{item['label']['file']} has an invalid bounding box.")
        if content == "both":
            img_rel = os.path.splitext(item["image"]["file"].removeprefix("images/"))[0]
            lbl_rel = os.path.splitext(item["label"]["file"].removeprefix("labels/"))[0]
            if img_rel != lbl_rel:
                raise ValueError(f"Image and label stems do not match: {img_rel} vs {lbl_rel}.")


def _slug_folder(name):
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60] or "output"


def delivery_export(request, report=_silent):
    sources = request["sources"]
    source_ids = request["sourceIds"]
    destination = request["destination"]
    target_kind = request.get("targetKind", "folder")
    content = request["content"]
    steps = request.get("steps") or []
    folder_name = request.get("folderName", "")
    layout = request.get("layout", "flat")
    pattern = request.get("pattern", "{stem}")
    start_index = int(request.get("startIndex", 1))
    padding = int(request.get("padding", 4))
    classes = request.get("classes") or []
    expected_items = request.get("expectedItems") or []
    confirmed_affected = bool(request.get("confirmedAffectedReview", False))
    min_free_bytes = request.get("minFreeBytes")  # optional override for testing low-disk handling

    if not os.path.isdir(destination):
        return status.missing("The destination directory is no longer available.")
    if os.path.realpath(destination) != destination:
        return status.denied("The destination directory changed. Confirm it again.")

    folder_error = _validate_folder_name(folder_name)
    if folder_error:
        return status.error(folder_error)
    pattern_error = _validate_pattern(pattern)
    if pattern_error:
        return status.error(pattern_error)
    if not expected_items:
        return status.error("There are no images selected to export.")

    folders, failure = _folders(sources, request.get("recursive"))
    if failure:
        return failure

    source_index_by_id = {sid: idx for idx, sid in enumerate(source_ids)}
    folder_basenames = [os.path.basename(root) for root in sources]
    reviewed_by_key = {(item["source"], item["name"]): item for item in request.get("items", [])}

    # Verify every frozen expected item against current disk state AND check naming collisions.
    seen_keys = set()
    verified_plan = []
    problems = []
    estimated_bytes = 0
    for done, exp in enumerate(expected_items, 1):
        source_idx = source_index_by_id.get(exp["directory"])
        if source_idx is None:
            return status.conflict("The selected source folders changed since the preview. Refresh the preview first.")
        root = sources[source_idx]
        name = exp["name"]
        stem = exp["outStem"]
        subdir = exp.get("outSubdir") or ""
        stem_err = _validate_stem(stem)
        if stem_err:
            return status.error(stem_err)
        if subdir and (".." in subdir or "/" in subdir or "\\" in subdir):
            return status.error("Invalid output subfolder name.")
        rel_prefix = f"{subdir}/" if subdir else ""
        key = _case_key(f"{rel_prefix}{stem}")
        if key in seen_keys:
            return status.error(f"Duplicate output filename: {rel_prefix}{stem}. Resolve collisions first.")
        seen_keys.add(key)

        inspected = project_images.run("inspect", root, "read", name, exp["fingerprint"])
        if inspected["status"] != "ok":
            reason = {"missing": "missing", "conflict": "changed"}.get(inspected["status"], "unreadable")
            if reason == "changed":
                return status.conflict(
                    f"{name} changed on disk after the preview was created. Refresh the preview before exporting."
                )
            if not request.get("skipProblems"):
                return status.conflict(f"{name} is no longer available ({reason}). Refresh the preview or skip problems.")
            problems.append({"name": name, "reason": reason})
            continue

        item_record = reviewed_by_key.get((source_idx, name))
        if content != "images" and item_record is None:
            return status.conflict(f"{name} is no longer reviewed. Refresh the preview before exporting.")
        if content != "images" and item_record["fingerprint"] != exp["fingerprint"]:
            return status.conflict(f"{name} annotations changed since the preview. Refresh the preview before exporting.")

        val = inspected["value"]
        estimated_bytes += _estimate_image_bytes(root, name, steps, val["width"], val["height"]) if content != "labels" else 1024
        verified_plan.append({
            "source": source_idx,
            "directory": exp["directory"],
            "folder": folder_basenames[source_idx],
            "name": name,
            "fingerprint": exp["fingerprint"],
            "width": val["width"],
            "height": val["height"],
            "boxes": item_record["boxes"] if item_record else [],
            "stem": stem,
            "subdir": subdir,
        })
        report("check", done, len(expected_items))

    if not verified_plan:
        return status.error("No valid images remain to export.")

    # Check free disk space before staging.
    free_bytes = shutil.disk_usage(destination).free
    required_bytes = estimated_bytes + (estimated_bytes if target_kind == "zip" else 0) + 1024 * 1024
    if min_free_bytes is not None:
        free_bytes = int(min_free_bytes)
    if free_bytes < required_bytes:
        return status.error("Not enough free disk space in the destination folder for this export.")

    stage = os.path.join(destination, f".scope-delivery-{uuid.uuid4().hex}")
    zip_temp = None
    written_items = []
    total_bytes = 0
    total_cut = 0
    total_dropped = 0
    empty_labels = 0
    try:
        os.makedirs(stage, exist_ok=True)
        for index, entry in enumerate(verified_plan, 1):
            root = sources[entry["source"]]
            name = entry["name"]
            rel_prefix = f"{entry['subdir']}/" if entry["subdir"] else ""
            stem = entry["stem"]

            if content == "labels":
                out_w, out_h, kept_boxes, cut, dropped = _geometry_preview(
                    entry["width"], entry["height"], steps, entry["boxes"]
                )
                ext = _output_extension(root, name, steps)
                data = None
            else:
                read = project_images.run("image", root, "read", name, entry["fingerprint"])
                if read["status"] != "ok":
                    raise ValueError(f"{name}: {read['message']}")
                try:
                    data, ext, out_w, out_h, kept_boxes, cut, dropped = _picture(
                        base64.b64decode(read["value"]["base64"]), name, steps, entry["boxes"]
                    )
                except Exception as error:
                    if not hasattr(error, "step"):
                        raise
                    return {**status.error(f"{name}: {error}"), "step": error.step}

            if (cut or dropped) and content != "images" and not confirmed_affected:
                return status.conflict(
                    f"Preprocessing clips or drops boxes on {name}. Review affected images in the preview before exporting labels."
                )

            total_cut += cut
            total_dropped += dropped

            manifest_entry = {
                "source": {
                    "directoryId": entry["directory"],
                    "folder": entry["folder"],
                    "name": name,
                    "fingerprint": entry["fingerprint"],
                },
            }

            if content != "labels":
                img_rel = f"images/{rel_prefix}{stem}{ext}"
                img_abs = os.path.join(stage, img_rel)
                os.makedirs(os.path.dirname(img_abs), exist_ok=True)
                with open(img_abs, "wb") as f:
                    f.write(data)
                total_bytes += len(data)
                manifest_entry["image"] = {
                    "file": img_rel,
                    "width": out_w,
                    "height": out_h,
                    "sha256": hashlib.sha256(data).hexdigest(),
                }
            else:
                # Labels-only manifest explicitly records the exact target image filenames and dimensions they match.
                manifest_entry["image"] = {
                    "file": f"images/{rel_prefix}{stem}{ext}",
                    "width": out_w,
                    "height": out_h,
                    "included": False,
                }

            if content != "images":
                rows = [yolo_row(*box) for box in kept_boxes]
                lbl_rel = f"labels/{rel_prefix}{stem}.txt"
                lbl_abs = os.path.join(stage, lbl_rel)
                os.makedirs(os.path.dirname(lbl_abs), exist_ok=True)
                lbl_text = "".join(row + "\n" for row in rows)
                with open(lbl_abs, "w", encoding="utf-8", newline="\n") as f:
                    f.write(lbl_text)
                total_bytes += len(lbl_text.encode("utf-8"))
                if not rows:
                    empty_labels += 1
                manifest_entry["label"] = {
                    "file": lbl_rel,
                    "boxes": len(rows),
                    "cutBoxes": cut,
                    "droppedBoxes": dropped,
                }
                manifest_entry["_expectedRows"] = rows

            written_items.append(manifest_entry)
            report("write", index, len(verified_plan))

        if content != "images":
            classes_text = "".join(f"{c['name']}\n" for c in classes)
            with open(os.path.join(stage, "classes.txt"), "w", encoding="utf-8", newline="\n") as f:
                f.write(classes_text)
            total_bytes += len(classes_text.encode("utf-8"))

        manifest_items = [{k: v for k, v in item.items() if not k.startswith("_")} for item in written_items]
        manifest = {
            "manifestVersion": 1,
            "kind": "delivery",
            "content": content,
            "createdAt": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
            "project": request["project"],
            "classes": [c["name"] for c in classes],
            "annotationRevision": request.get("annotationRevision", 0),
            "recipe": request.get("recipe"),
            "naming": {
                "folderName": folder_name.strip(),
                "layout": layout,
                "pattern": pattern.strip(),
                "startIndex": start_index,
                "padding": padding,
            },
            "counts": {
                "images": len(written_items) if content != "labels" else 0,
                "labels": len(written_items) if content != "images" else 0,
                "emptyLabels": empty_labels,
                "cutBoxes": total_cut,
                "droppedBoxes": total_dropped,
                "leftOut": len(problems),
            },
            "leftOut": problems,
            "items": manifest_items,
        }
        manifest_text = json.dumps(manifest, indent=2, ensure_ascii=False)
        with open(os.path.join(stage, "manifest.json"), "w", encoding="utf-8") as f:
            f.write(manifest_text)
        total_bytes += len(manifest_text.encode("utf-8"))

        _verify_delivery(stage, content, written_items, classes)

        if target_kind == "zip":
            _ignore_cancelling()
            root_name = f"{_slug_folder(folder_name)}-v1"
            zip_filename = f"{uuid.uuid4().hex}.zip"
            zip_temp = os.path.join(destination, f".scope-delivery-{zip_filename}")
            zip_final = os.path.join(destination, zip_filename)
            with zipfile.ZipFile(zip_temp, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
                for dirpath, dirnames, filenames in os.walk(stage):
                    dirnames.sort()
                    for filename in sorted(filenames):
                        full = os.path.join(dirpath, filename)
                        rel = os.path.relpath(full, stage).replace(os.sep, "/")
                        zf.write(full, f"{root_name}/{rel}")
            with zipfile.ZipFile(zip_temp, "r") as zf:
                bad = zf.testzip()
                if bad is not None:
                    raise ValueError(f"ZIP archive verification failed at {bad}.")
            os.rename(zip_temp, zip_final)
            zip_temp = None
            return status.ok({
                "name": root_name,
                "target": "zip",
                "zipFile": zip_filename,
                "downloadName": f"{root_name}.zip",
                "content": content,
                "imageCount": len(written_items) if content != "labels" else 0,
                "labelCount": len(written_items) if content != "images" else 0,
                "emptyLabelCount": empty_labels,
                "leftOut": len(problems),
                "cutBoxes": total_cut,
                "droppedBoxes": total_dropped,
                "totalBytes": os.path.getsize(zip_final),
                "classes": [c["name"] for c in classes],
            })

        published = _publish(stage, destination, folder_name.strip())
        return status.ok({
            "name": published,
            "target": "folder",
            "path": os.path.join(destination, published),
            "content": content,
            "imageCount": len(written_items) if content != "labels" else 0,
            "labelCount": len(written_items) if content != "images" else 0,
            "emptyLabelCount": empty_labels,
            "leftOut": len(problems),
            "cutBoxes": total_cut,
            "droppedBoxes": total_dropped,
            "totalBytes": total_bytes,
            "classes": [c["name"] for c in classes],
        })
    except ValueError as error:
        return status.error(str(error))
    finally:
        shutil.rmtree(stage, ignore_errors=True)
        if zip_temp and os.path.exists(zip_temp):
            try:
                os.remove(zip_temp)
            except OSError:
                pass
