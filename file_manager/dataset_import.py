"""Scans a folder and copies it into a project's own storage (Plan 17.2).

The source is only ever read. `copy` writes into a folder that must not exist yet, which the caller
renames into place once it has recorded the copy, so a stopped import leaves nothing half-made
behind. Links and special files are never followed or copied.
"""

import hashlib
import json
import os
import shutil
import signal
import stat
import sys
import zipfile
from collections import Counter

from . import status

IMAGES = {"png", "jpg", "jpeg", "webp"}
MAX_FILES = 200_000
MAX_EXTRACTED_BYTES = 20 * 1024 * 1024 * 1024  # 20 GiB
MAX_EXPANSION_RATIO = 50
CHUNK = 1024 * 1024


class Stopped(Exception):
    pass


def _inside(folder, path):
    return path == folder or path.startswith(folder.rstrip(os.sep) + os.sep)


def _walk(source):
    """(files, excluded): every ordinary file as (relative path, stat), and what was left out."""
    files, excluded = [], []
    pending = [""]
    while pending:
        parent = pending.pop()
        with os.scandir(os.path.join(source, parent)) as entries:
            for entry in entries:
                name = f"{parent}/{entry.name}" if parent else entry.name
                info = entry.stat(follow_symlinks=False)
                if entry.name.startswith("."):
                    excluded.append((name, "hidden"))
                elif stat.S_ISLNK(info.st_mode):
                    excluded.append((name, "link"))
                elif stat.S_ISDIR(info.st_mode):
                    pending.append(name)
                elif not stat.S_ISREG(info.st_mode):
                    excluded.append((name, "special file"))
                elif "\\" in entry.name:
                    excluded.append((name, "backslash in the name"))
                else:
                    files.append((name, info))
                    if len(files) > MAX_FILES:
                        raise ValueError(f"This folder has more than {MAX_FILES:,} files.")
    files.sort(key=lambda item: (item[0].casefold(), item[0]))
    return files, excluded


def _check(source, workspace):
    """The real source and workspace, or a failure result."""
    real, home = os.path.realpath(source), os.path.realpath(workspace)
    if not os.path.isdir(real):
        return None, status.missing("That folder is no longer there.")
    if _inside(home, real) or _inside(real, home):
        return None, status.denied("Choose a folder outside the S.C.O.P.E. workspace.")
    return (real, home), None


def _collisions(names):
    """Names that would become one file on a disk that ignores letter case."""
    seen = {}
    for name in names:
        seen.setdefault(name.casefold(), []).append(name)
    return [group for group in seen.values() if len(group) > 1]


def scan(source, workspace):
    paths, failure = _check(source, workspace)
    if failure:
        return failure
    real, home = paths
    try:
        files, excluded = _walk(real)
    except ValueError as error:
        return status.error(str(error))
    except OSError:
        return status.error("Part of this folder can't be read.")
    if _collisions([name for name, _ in files]):
        return status.conflict("Some file names differ only by letter case. Rename them and try again.")
    images = [name for name, _ in files if name.rsplit(".", 1)[-1].lower() in IMAGES]
    other = [name for name, _ in files if name.rsplit(".", 1)[-1].lower() not in IMAGES]
    ext_counts = Counter(
        (os.path.splitext(name)[1].lower() or "(no extension)") for name in other
    )
    label_candidates = sum(1 for name in other if name.lower().endswith(".txt"))
    return status.ok({
        "images": len(images),
        "otherFiles": len(other),
        "bytes": sum(info.st_size for _, info in files),
        "freeBytes": shutil.disk_usage(home).free,
        "folders": len({os.path.dirname(name) for name in images}),
        "excluded": len(excluded),
        "excludedExamples": [{"name": name, "reason": reason} for name, reason in excluded[:20]],
        "unsupportedExtensions": [
            {"ext": ext, "count": count}
            for ext, count in sorted(ext_counts.items(), key=lambda item: (-item[1], item[0]))[:20]
        ],
        "labelCandidates": label_candidates,
    })


def _copy_file(source, target, expected):
    """Copies one file and returns its SHA-256, checking that it did not change meanwhile."""
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    digest = hashlib.sha256()
    with os.fdopen(os.open(source, flags), "rb") as reader, open(target, "xb") as writer:
        while chunk := reader.read(CHUNK):
            digest.update(chunk)
            writer.write(chunk)
        after = os.fstat(reader.fileno())
    if (after.st_size, after.st_mtime_ns) != (expected.st_size, expected.st_mtime_ns):
        raise ValueError("A file changed while it was being copied. Try the import again.")
    # What reached the disk, not what was sent to it.
    check = hashlib.sha256()
    with open(target, "rb") as reader:
        while chunk := reader.read(CHUNK):
            check.update(chunk)
    if check.digest() != digest.digest():
        raise ValueError("A copy did not match its source. Try the import again.")
    return digest.hexdigest()


def copy(source, workspace, staging, progress=lambda done, total: None):
    """Copies the folder into `staging/files` and lists it in `staging/index.json`."""
    paths, failure = _check(source, workspace)
    if failure:
        return failure
    real, home = paths
    staging = os.path.abspath(staging)
    if not _inside(home, os.path.realpath(os.path.dirname(staging))):
        return status.denied("The copy has to stay inside the workspace.")
    if os.path.exists(staging):
        return status.conflict("That import folder already exists.")
    made = False
    try:
        files, _ = _walk(real)
        if not any(name.rsplit(".", 1)[-1].lower() in IMAGES for name, _ in files):
            return status.error("This folder has no PNG, JPEG or WebP images.")
        if _collisions([name for name, _ in files]):
            return status.conflict("Some file names differ only by letter case. Rename them and try again.")
        total = sum(info.st_size for _, info in files)
        if total > shutil.disk_usage(home).free:
            return status.error("There is not enough free space for this folder.")
        os.makedirs(os.path.join(staging, "files"), mode=0o700)
        made = True
        index = []
        for position, (name, info) in enumerate(files):
            target = os.path.join(staging, "files", *name.split("/"))
            os.makedirs(os.path.dirname(target), mode=0o700, exist_ok=True)
            # A folder above the file may have been swapped for a link since the scan.
            if not _inside(real, os.path.realpath(os.path.join(real, name))):
                raise ValueError("The folder changed while it was being copied.")
            digest = _copy_file(os.path.join(real, name), target, info)
            index.append({"path": name, "size": info.st_size, "sha256": digest})
            progress(position + 1, len(files))
        with open(os.path.join(staging, "index.json"), "x", encoding="utf-8") as output:
            json.dump(index, output)
        made = False
        return status.ok({
            "files": len(index),
            "images": sum(entry["path"].rsplit(".", 1)[-1].lower() in IMAGES for entry in index),
            "bytes": total,
            # The same content imported again has the same value.
            "fingerprint": hashlib.sha256("\n".join(f"{e['sha256']} {e['path']}" for e in index).encode()).hexdigest(),
        })
    except ValueError as error:
        return status.error(str(error))
    except OSError:
        return status.error("The folder could not be copied. Check that it can be read and that there is free space.")
    finally:
        if made:
            shutil.rmtree(staging, ignore_errors=True)


def _safe_archive_path(raw_name):
    """Validates a ZIP entry path and returns normalized forward-slash relative path, or raises ValueError."""
    if not raw_name or "\0" in raw_name or "\\" in raw_name:
        raise ValueError(f"Archive contains an unsafe path: {raw_name!r}")
    if raw_name.startswith("/") or (len(raw_name) >= 2 and raw_name[1] == ":"):
        raise ValueError(f"Archive contains an absolute path: {raw_name!r}")
    parts = [p for p in raw_name.split("/") if p != ""]
    if not parts or any(part in (".", "..") for part in parts):
        raise ValueError(f"Archive contains path traversal: {raw_name!r}")
    return "/".join(parts)


def extract(
    archive_path,
    workspace,
    staging,
    progress=lambda done, total: None,
    max_bytes=MAX_EXTRACTED_BYTES,
    max_ratio=MAX_EXPANSION_RATIO,
    max_files=MAX_FILES,
):
    """Safely extracts a ZIP archive into `staging/files` and indexes it identically to `copy`."""
    home = os.path.realpath(workspace)
    staging = os.path.abspath(staging)
    if not _inside(home, os.path.realpath(os.path.dirname(staging))):
        return status.denied("The extracted copy has to stay inside the workspace.")
    if os.path.exists(staging):
        return status.conflict("That import folder already exists.")
    if not os.path.isfile(archive_path):
        return status.missing("The downloaded archive is missing.")

    made = False
    try:
        archive_size = os.path.getsize(archive_path)
        free_bytes = shutil.disk_usage(home).free
        ratio_cap = max(50 * 1024 * 1024, archive_size * max_ratio)
        hard_byte_limit = min(max_bytes, ratio_cap, free_bytes)

        with zipfile.ZipFile(archive_path, "r") as zf:
            members = []
            seen_casefold = set()
            for info in zf.infolist():
                if info.is_dir():
                    continue
                unix_mode = info.external_attr >> 16
                if unix_mode:
                    if stat.S_ISLNK(unix_mode):
                        raise ValueError(f"Archive contains a symlink ({info.filename}), which is not allowed.")
                    if stat.S_IFMT(unix_mode) not in (0, stat.S_IFREG):
                        raise ValueError(f"Archive contains a special file ({info.filename}), which is not allowed.")
                rel = _safe_archive_path(info.filename)
                # Skip hidden macOS metadata entries like __MACOSX or dotfiles.
                parts = rel.split("/")
                if any(part.startswith(".") or part == "__MACOSX" for part in parts):
                    continue
                key = rel.casefold()
                if key in seen_casefold:
                    raise ValueError(f"Archive contains duplicate or case-conflicting path: {rel}")
                seen_casefold.add(key)
                members.append((rel, info))
                if len(members) > max_files:
                    raise ValueError(f"Archive has more than {max_files:,} files.")

            if not members:
                return status.error("This archive has no usable files.")
            if not any(rel.rsplit(".", 1)[-1].lower() in IMAGES for rel, _ in members):
                return status.error("This archive has no PNG, JPEG or WebP images.")

            members.sort(key=lambda item: (item[0].casefold(), item[0]))
            os.makedirs(os.path.join(staging, "files"), mode=0o700)
            made = True

            index = []
            total_written = 0
            for position, (rel, info) in enumerate(members):
                target = os.path.join(staging, "files", *rel.split("/"))
                if not _inside(os.path.realpath(os.path.join(staging, "files")), os.path.abspath(target)):
                    raise ValueError(f"Archive entry escapes staging directory: {rel}")
                os.makedirs(os.path.dirname(target), mode=0o700, exist_ok=True)
                digest = hashlib.sha256()
                file_bytes = 0
                with zf.open(info, "r") as reader, open(target, "xb") as writer:
                    while chunk := reader.read(CHUNK):
                        file_bytes += len(chunk)
                        total_written += len(chunk)
                        if total_written > hard_byte_limit:
                            raise ValueError("Archive extraction exceeded size, expansion ratio or free disk space limits.")
                        digest.update(chunk)
                        writer.write(chunk)
                # Re-verify written file digest on disk.
                verify = hashlib.sha256()
                with open(target, "rb") as reader:
                    while chunk := reader.read(CHUNK):
                        verify.update(chunk)
                if verify.digest() != digest.digest():
                    raise ValueError(f"Extracted file {rel} failed verification.")
                index.append({"path": rel, "size": file_bytes, "sha256": digest.hexdigest()})
                progress(position + 1, len(members))

            with open(os.path.join(staging, "index.json"), "x", encoding="utf-8") as output:
                json.dump(index, output)
            made = False
            return status.ok({
                "files": len(index),
                "images": sum(entry["path"].rsplit(".", 1)[-1].lower() in IMAGES for entry in index),
                "bytes": total_written,
                "fingerprint": hashlib.sha256("\n".join(f"{e['sha256']} {e['path']}" for e in index).encode()).hexdigest(),
            })
    except zipfile.BadZipFile:
        return status.error("The downloaded file is not a valid ZIP archive.")
    except ValueError as error:
        return status.error(str(error))
    except OSError:
        return status.error("The archive could not be extracted. Check available disk space.")
    finally:
        if made:
            shutil.rmtree(staging, ignore_errors=True)


def derive(source_files_root, workspace, staging, steps, progress=lambda done, total: None):
    """Materializes a derived managed dataset by applying a preprocessing pipeline once to every image."""
    import io
    from vision.project_preview import run_steps

    real_src = os.path.realpath(source_files_root)
    home = os.path.realpath(workspace)
    staging = os.path.abspath(staging)
    if not os.path.isdir(real_src):
        return status.missing("The source dataset folder is missing.")
    if not _inside(home, real_src):
        return status.denied("Source dataset must belong to the active workspace.")
    if not _inside(home, os.path.realpath(os.path.dirname(staging))):
        return status.denied("The derived dataset has to stay inside the workspace.")
    if os.path.exists(staging):
        return status.conflict("That staging folder already exists.")
    if not steps:
        return status.error("Choose a recipe with at least one enabled preprocessing step.")

    made = False
    try:
        files, _ = _walk(real_src)
        image_files = [(name, info) for name, info in files if name.rsplit(".", 1)[-1].lower() in IMAGES]
        if not image_files:
            return status.error("This dataset has no supported images to process.")

        os.makedirs(os.path.join(staging, "files"), mode=0o700)
        made = True
        index = []
        seen = set()
        total_written = 0
        for position, (name, _info) in enumerate(image_files):
            src_abs = os.path.join(real_src, *name.split("/"))
            with open(src_abs, "rb") as reader:
                raw = reader.read()
            processed, _labels = run_steps(raw, steps, ())
            with io.BytesIO() as buf:
                processed.save(buf, "PNG", compress_level=3, exif=b"")
                data = buf.getvalue()

            dir_part = os.path.dirname(name)
            stem = os.path.splitext(os.path.basename(name))[0]
            out_rel = f"{dir_part}/{stem}.png" if dir_part else f"{stem}.png"
            # Disambiguate if a.jpg and a.png existed in the same folder.
            if out_rel.casefold() in seen:
                ext = os.path.splitext(name)[1].lstrip(".").lower()
                out_rel = f"{dir_part}/{stem}_{ext}.png" if dir_part else f"{stem}_{ext}.png"
            seen.add(out_rel.casefold())

            target = os.path.join(staging, "files", *out_rel.split("/"))
            os.makedirs(os.path.dirname(target), mode=0o700, exist_ok=True)
            with open(target, "xb") as writer:
                writer.write(data)
            digest = hashlib.sha256(data).hexdigest()
            with open(target, "rb") as verifier:
                if hashlib.sha256(verifier.read()).hexdigest() != digest:
                    raise ValueError(f"Derived image {out_rel} failed verification.")
            total_written += len(data)
            index.append({"path": out_rel, "size": len(data), "sha256": digest})
            progress(position + 1, len(image_files))

        index.sort(key=lambda item: (item["path"].casefold(), item["path"]))
        with open(os.path.join(staging, "index.json"), "x", encoding="utf-8") as output:
            json.dump(index, output)
        made = False
        return status.ok({
            "files": len(index),
            "images": len(index),
            "bytes": total_written,
            "fingerprint": hashlib.sha256("\n".join(f"{e['sha256']} {e['path']}" for e in index).encode()).hexdigest(),
        })
    except ValueError as error:
        return status.error(str(error))
    except OSError:
        return status.error("Could not write the derived dataset. Check available disk space.")
    finally:
        if made:
            shutil.rmtree(staging, ignore_errors=True)


def _progress(done, total):
    print(json.dumps({"done": done, "total": total}), file=sys.stderr, flush=True)


def _stop(*_):
    raise Stopped()


def main():
    operation, source, workspace, *rest = sys.argv[1:]
    signal.signal(signal.SIGTERM, _stop)
    try:
        if operation == "scan":
            result = scan(source, workspace)
        elif operation == "copy":
            result = copy(source, workspace, rest[0], _progress)
        elif operation == "extract":
            result = extract(source, workspace, rest[0], _progress)
        elif operation == "derive":
            payload = json.load(sys.stdin)
            result = derive(source, workspace, rest[0], payload.get("steps", []), _progress)
        else:
            raise ValueError("Unknown import operation")
    except (Stopped, KeyboardInterrupt):
        result = status.error("The import was stopped.")
    print(json.dumps(result))


if __name__ == "__main__":
    main()
