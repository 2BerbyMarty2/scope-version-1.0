"""
Reading what's there: everything here needs read access (Rule 2), and `walk` /
`search` / `folder_summary` are all capped so a huge folder can't hang the app
(Rule 7).
"""

from __future__ import annotations

import json
import os
import stat as stat_module
from datetime import datetime, timezone

from . import status

_CONTENT_TYPES = {
    "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "gif": "image/gif",
    "webp": "image/webp", "bmp": "image/bmp", "tif": "image/tiff", "tiff": "image/tiff",
    "json": "application/json", "txt": "text/plain", "csv": "text/csv",
    "xml": "application/xml", "yaml": "application/yaml", "yml": "application/yaml",
    "pt": "application/octet-stream", "pth": "application/octet-stream", "onnx": "application/octet-stream",
    "mp4": "video/mp4", "mov": "video/quicktime", "avi": "video/x-msvideo",
    "pdf": "application/pdf", "zip": "application/zip",
}


def _content_type(absolute_path):

    extension = os.path.splitext(absolute_path)[1].lstrip(".").lower()

    return _CONTENT_TYPES.get(extension, "application/octet-stream")


def _join_rel(parent_relative, name):
    """`parent_relative` and `name` joined with '/', whatever separator the caller used."""

    parent = parent_relative.strip("/\\")

    return f"{parent}/{name}" if parent else name


def _entry(absolute_path, relative_path):
    """One FileEntry: kind is from lstat, so a symlink is always reported as 'symlink', never as what it points to."""

    info = os.lstat(absolute_path)

    if stat_module.S_ISLNK(info.st_mode):
        kind = "symlink"
    elif stat_module.S_ISDIR(info.st_mode):
        kind = "directory"
    elif stat_module.S_ISREG(info.st_mode):
        kind = "file"
    else:
        kind = "other"

    name = os.path.basename(absolute_path.rstrip(os.sep)) or absolute_path

    extension = None

    if kind == "file":

        suffix = os.path.splitext(name)[1]

        extension = suffix[1:].lower() if suffix else None

    return {
        "name": name,
        "path": relative_path,
        "kind": kind,
        "size_bytes": info.st_size if kind == "file" else None,
        "revision": f"{info.st_dev}:{info.st_ino}:{info.st_size}:{info.st_mtime_ns}:{info.st_ctime_ns}",
        "modified_at": datetime.fromtimestamp(info.st_mtime, timezone.utc).isoformat(),
        "extension": extension,
    }


class BrowsingMixin:

    def list(self, directory, path):

        if not self._assert_access(directory, "read"):
            return status.denied("This directory doesn't allow reading.")

        ok, resolved = self._resolve(directory, path)

        if not ok:
            return resolved

        if not os.path.exists(resolved):
            return status.missing("That folder doesn't exist.")

        if not os.path.isdir(resolved):
            return status.error("That path is a file, not a folder.")

        try:

            with os.scandir(resolved) as entries:
                items = [_entry(entry.path, _join_rel(path, entry.name)) for entry in entries]

        except OSError as error:

            return status.failed(error)

        items.sort(key=lambda item: (item["kind"] != "directory", item["name"].lower()))

        return status.ok(items)

    def stat(self, directory, path):

        if not self._assert_access(directory, "read"):
            return status.denied("This directory doesn't allow reading.")

        ok, resolved = self._resolve(directory, path)

        if not ok:
            return resolved

        if not os.path.lexists(resolved):
            return status.missing("That path doesn't exist.")

        try:
            return status.ok(_entry(resolved, path))
        except OSError as error:
            return status.failed(error)

    def exists(self, directory, path):

        if not self._assert_access(directory, "read"):
            return status.denied("This directory doesn't allow reading.")

        ok, resolved = self._resolve(directory, path)

        if not ok:
            return resolved

        return status.ok(os.path.lexists(resolved))

    def walk(self, directory, path, max_depth=8, max_entries=5000):

        if not self._assert_access(directory, "read"):
            return status.denied("This directory doesn't allow reading.")

        ok, resolved = self._resolve(directory, path)

        if not ok:
            return resolved

        if not os.path.exists(resolved):
            return status.missing("That folder doesn't exist.")

        if not os.path.isdir(resolved):
            return status.error("That path is a file, not a folder.")

        base_real = os.path.realpath(os.path.expanduser(directory.path))
        entries = []
        truncated = False
        seen_real_dirs = set()

        def recurse(absolute_dir, relative_dir, depth):

            nonlocal truncated

            if truncated:
                return

            real_dir = os.path.realpath(absolute_dir)

            if real_dir in seen_real_dirs:
                # A symlink cycle: we've already walked this real folder.
                return

            seen_real_dirs.add(real_dir)

            try:
                children = sorted(os.scandir(absolute_dir), key=lambda entry: entry.name.lower())
            except OSError:
                return

            for child in children:

                if len(entries) >= max_entries:
                    truncated = True
                    return

                child_relative = _join_rel(relative_dir, child.name)
                entry = _entry(child.path, child_relative)
                entries.append(entry)

                if entry["kind"] == "directory" and depth < max_depth:

                    recurse(child.path, child_relative, depth + 1)

                elif entry["kind"] == "symlink" and depth < max_depth and os.path.isdir(child.path):

                    # Only follow a symlinked folder after checking it still leads inside the directory.
                    target_real = os.path.realpath(child.path)

                    if os.path.commonpath([base_real, target_real]) == base_real:
                        recurse(child.path, child_relative, depth + 1)

        recurse(resolved, path, 0)

        return status.ok({"entries": entries, "truncated": truncated})

    def search(self, directory, path, query, max_results=200, max_depth=8):

        if not self._assert_access(directory, "read"):
            return status.denied("This directory doesn't allow reading.")

        walked = self.walk(directory, path, max_depth=max_depth, max_entries=5000)

        if walked["status"] != "ok":
            return walked

        needle = query.lower()
        matches = []
        truncated = walked["value"]["truncated"]

        for entry in walked["value"]["entries"]:

            if needle not in entry["name"].lower():
                continue

            if len(matches) >= max_results:
                truncated = True
                break

            matches.append(entry)

        return status.ok({"entries": matches, "truncated": truncated})

    def read_bytes(self, directory, path, start=None, end=None):

        if not self._assert_access(directory, "read"):
            return status.denied("This directory doesn't allow reading.")

        ok, resolved = self._resolve(directory, path)

        if not ok:
            return resolved

        if not os.path.exists(resolved):
            return status.missing("That file doesn't exist.")

        if not os.path.isfile(resolved):
            return status.error("That path is a folder, not a file.")

        try:

            size = os.path.getsize(resolved)

            if start is None and end is None:

                with open(resolved, "rb") as file:
                    data = file.read()

                return status.ok({
                    "data": data, "size_bytes": size, "content_type": _content_type(resolved),
                    "range": None, "range_satisfiable": True,
                })

            first = max(0, start or 0)
            last = size - 1 if end is None else min(end, size - 1)

            if size == 0 or first > last or first >= size:

                return status.ok({
                    "data": b"", "size_bytes": size, "content_type": _content_type(resolved),
                    "range": None, "range_satisfiable": False,
                })

            with open(resolved, "rb") as file:
                file.seek(first)
                data = file.read(last - first + 1)

        except OSError as error:

            return status.failed(error)

        return status.ok({
            "data": data, "size_bytes": size, "content_type": _content_type(resolved),
            "range": {"start": first, "end": last}, "range_satisfiable": True,
        })

    def read_text(self, directory, path, max_bytes=2_000_000, encoding="utf-8"):

        raw = self.read_bytes(directory, path, start=0, end=max_bytes - 1)

        if raw["status"] != "ok":
            return raw

        text = raw["value"]["data"].decode(encoding, errors="replace")
        truncated = raw["value"]["size_bytes"] > max_bytes

        return status.ok({"text": text, "truncated": truncated})

    def read_json(self, directory, path):

        raw = self.read_bytes(directory, path)

        if raw["status"] != "ok":
            return raw

        try:
            return status.ok(json.loads(raw["value"]["data"]))
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            return status.error(f"That file isn't valid JSON: {error}")

    def folder_summary(self, directory, path, max_depth=8, max_entries=5000):

        if not self._assert_access(directory, "read"):
            return status.denied("This directory doesn't allow reading.")

        walked = self.walk(directory, path, max_depth=max_depth, max_entries=max_entries)

        if walked["status"] != "ok":
            return walked

        file_count = 0
        folder_count = 0
        total_size = 0
        by_extension = {}

        for entry in walked["value"]["entries"]:

            if entry["kind"] == "directory":

                folder_count += 1

            elif entry["kind"] == "file":

                file_count += 1
                size = entry["size_bytes"] or 0
                total_size += size
                extension = entry["extension"] or ""
                bucket = by_extension.setdefault(extension, {"count": 0, "size_bytes": 0})
                bucket["count"] += 1
                bucket["size_bytes"] += size

        return status.ok({
            "file_count": file_count,
            "folder_count": folder_count,
            "total_size_bytes": total_size,
            "by_extension": by_extension,
            "truncated": walked["value"]["truncated"],
        })
