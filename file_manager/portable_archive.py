"""Packs and unpacks verified portable S.C.O.P.E. project archives (.scope-project.zip, Plan 19.3 / 17.5).

Archives hold `archive.json` (metadata, labels, recipes, graph, dataset records and per-file SHA-256 checksums)
plus every managed dataset file under `datasets/<datasetId>/files/<relPath>`. Never includes secrets, grants or staging.
"""

import hashlib
import json
import os
import shutil
import stat
import sys
import zipfile

from . import status
from .dataset_import import CHUNK, MAX_EXPANSION_RATIO, MAX_EXTRACTED_BYTES, MAX_FILES, _inside, _safe_archive_path


def pack(manifest, dataset_roots, output_zip):
    """Creates a verified .scope-project.zip atomically."""
    output_zip = os.path.abspath(output_zip)
    tmp_zip = output_zip + ".tmp"
    try:
        with zipfile.ZipFile(tmp_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=5) as zf:
            zf.writestr("archive.json", json.dumps(manifest, indent=2, ensure_ascii=False).encode("utf-8"))
            for entry in manifest.get("files", []):
                ds_id = entry["datasetId"]
                rel = _safe_archive_path(entry["relPath"])
                root = dataset_roots.get(ds_id)
                if not root or not os.path.isdir(root):
                    return status.missing(f"Files for dataset {ds_id} are missing from the workspace.")
                full = os.path.realpath(os.path.join(root, *rel.split("/")))
                if not _inside(os.path.realpath(root), full) or not os.path.isfile(full):
                    return status.missing(f"Managed file {rel} is missing.")
                zf.write(full, f"datasets/{ds_id}/files/{rel}")
        with zipfile.ZipFile(tmp_zip, "r") as zf:
            bad = zf.testzip()
            if bad is not None:
                return status.error(f"Portable archive verification failed at {bad}.")
        os.rename(tmp_zip, output_zip)
        return status.ok({"bytes": os.path.getsize(output_zip)})
    except (OSError, ValueError) as error:
        return status.error(f"Could not create portable archive: {error}")
    finally:
        if os.path.exists(tmp_zip):
            try:
                os.remove(tmp_zip)
            except OSError:
                pass


def unpack(archive_zip, workspace, staging):
    """Extracts and SHA-256-verifies a portable project archive into `staging`."""
    home = os.path.realpath(workspace)
    staging = os.path.abspath(staging)
    if not _inside(home, os.path.realpath(os.path.dirname(staging))):
        return status.denied("Staging must stay inside the workspace.")
    if os.path.exists(staging):
        return status.conflict("That staging folder already exists.")
    if not os.path.isfile(archive_zip):
        return status.missing("The archive file is missing.")

    made = False
    try:
        archive_size = os.path.getsize(archive_zip)
        free_bytes = shutil.disk_usage(home).free
        hard_limit = min(MAX_EXTRACTED_BYTES, max(50 * 1024 * 1024, archive_size * MAX_EXPANSION_RATIO), free_bytes)

        with zipfile.ZipFile(archive_zip, "r") as zf:
            infos = zf.infolist()
            if len(infos) > MAX_FILES + 2:
                return status.error("Archive contains too many entries.")
            by_path = {}
            seen_casefold = set()
            for info in infos:
                if info.is_dir():
                    continue
                unix_mode = info.external_attr >> 16
                if unix_mode and (stat.S_ISLNK(unix_mode) or stat.S_IFMT(unix_mode) not in (0, stat.S_IFREG)):
                    return status.error(f"Archive contains an unsupported entry: {info.filename}")
                rel = _safe_archive_path(info.filename)
                key = rel.casefold()
                if key in seen_casefold:
                    return status.error(f"Archive contains duplicate path: {rel}")
                seen_casefold.add(key)
                by_path[rel] = info

            if "archive.json" not in by_path:
                return status.error("Not a valid S.C.O.P.E. portable archive (missing archive.json).")
            manifest_bytes = zf.read(by_path["archive.json"])
            if len(manifest_bytes) > 50 * 1024 * 1024:
                return status.error("Archive manifest exceeds 50 MiB limit.")
            manifest = json.loads(manifest_bytes.decode("utf-8"))

            os.makedirs(staging, mode=0o700)
            made = True
            total_written = 0
            for entry in manifest.get("files", []):
                ds_id = entry["datasetId"]
                rel = _safe_archive_path(entry["relPath"])
                arc_path = f"datasets/{ds_id}/files/{rel}"
                info = by_path.get(arc_path)
                if info is None:
                    raise ValueError(f"Archive is missing expected file: {arc_path}")
                target = os.path.join(staging, "datasets", ds_id, "files", *rel.split("/"))
                if not _inside(os.path.realpath(staging), os.path.abspath(target)):
                    raise ValueError(f"Archive entry escapes staging: {arc_path}")
                os.makedirs(os.path.dirname(target), mode=0o700, exist_ok=True)
                digest = hashlib.sha256()
                size = 0
                with zf.open(info, "r") as reader, open(target, "xb") as writer:
                    while chunk := reader.read(CHUNK):
                        size += len(chunk)
                        total_written += len(chunk)
                        if total_written > hard_limit:
                            raise ValueError("Archive extraction exceeded size or free disk space limits.")
                        digest.update(chunk)
                        writer.write(chunk)
                if digest.hexdigest() != entry["sha256"] or size != int(entry["size"]):
                    raise ValueError(f"Checksum mismatch for {rel}. The archive may be corrupted.")

            # Write verified index.json per dataset inside staging.
            by_dataset = {}
            for entry in manifest.get("files", []):
                by_dataset.setdefault(entry["datasetId"], []).append({
                    "path": entry["relPath"], "size": entry["size"], "sha256": entry["sha256"],
                })
            for ds in manifest.get("datasets", []):
                ds_stage = os.path.join(staging, "datasets", ds["id"])
                os.makedirs(os.path.join(ds_stage, "files"), mode=0o700, exist_ok=True)
                with open(os.path.join(ds_stage, "index.json"), "w", encoding="utf-8") as out:
                    json.dump(by_dataset.get(ds["id"], []), out)

            made = False
            return status.ok({"manifest": manifest, "bytes": total_written})
    except zipfile.BadZipFile:
        return status.error("That file is not a valid ZIP archive.")
    except (ValueError, KeyError, json.JSONDecodeError) as error:
        return status.error(str(error))
    except OSError:
        return status.error("Could not extract the portable archive. Check available disk space.")
    finally:
        if made:
            shutil.rmtree(staging, ignore_errors=True)


def main():
    operation = sys.argv[1]
    if operation == "pack":
        payload = json.load(sys.stdin)
        result = pack(payload["manifest"], payload["datasetRoots"], sys.argv[2])
    elif operation == "unpack":
        result = unpack(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        result = status.error("Unknown portable_archive operation.")
    print(json.dumps(result))


if __name__ == "__main__":
    main()
