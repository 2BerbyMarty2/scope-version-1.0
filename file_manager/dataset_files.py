"""
Sends removed managed datasets or individual dataset files to the OS Trash (Plan 19.1+),
printing one JSON result:

    python -m file_manager.dataset_files trash <datasets folder> <dataset id>
    python -m file_manager.dataset_files trash-files <datasets folder> <dataset id>
        (reads JSON {"paths": ["rel/path.jpg", ...]} from stdin)
"""

import json
import os
import re
import sys

from . import Directory, FileManager, is_full_path, status

DATASET_ID = re.compile(r"(?!\.{1,2}$)[A-Za-z0-9._-]{1,160}")
files = FileManager()


def trash(datasets_dir, dataset_id):
    if not DATASET_ID.fullmatch(dataset_id) or not is_full_path(datasets_dir):
        return status.denied("That is not a managed dataset folder.")
    folder = os.path.join(datasets_dir, dataset_id)
    if not os.path.lexists(folder):
        return status.missing("This dataset has no folder.")
    # A link could lead outside the project's datasets directory.
    if os.path.islink(folder) or not os.path.isdir(folder):
        return status.denied("That is not a managed dataset folder.")
    return files.remove(Directory(path=datasets_dir, access="write"), dataset_id)


def _prune_empty_parents(start_dir, stop_dir):
    cur = start_dir
    while cur != stop_dir and cur.startswith(stop_dir + os.sep):
        try:
            os.rmdir(cur)
        except OSError:
            break
        cur = os.path.dirname(cur)


def trash_files(datasets_dir, dataset_id, rel_paths):
    if not DATASET_ID.fullmatch(dataset_id) or not is_full_path(datasets_dir):
        return status.denied("That is not a managed dataset folder.")
    files_dir = os.path.join(datasets_dir, dataset_id, "files")
    if not os.path.lexists(files_dir) or os.path.islink(files_dir) or not os.path.isdir(files_dir):
        return status.missing("This dataset has no files folder.")
    files_real = os.path.realpath(files_dir)

    trashed = 0
    for rel in rel_paths:
        if not isinstance(rel, str) or not rel or "\0" in rel or "\\" in rel or rel.startswith("/"):
            return status.denied("Invalid relative file path.")
        parts = rel.split("/")
        if any(part in ("", ".", "..") for part in parts):
            return status.denied("Invalid relative file path.")
        target = os.path.join(files_real, *parts)
        if not os.path.lexists(target):
            continue
        if os.path.islink(target) or os.path.isdir(target):
            return status.denied("Only regular files inside the dataset can be trashed.")
        parent_real = os.path.realpath(os.path.dirname(target))
        if parent_real != files_real and not parent_real.startswith(files_real + os.sep):
            return status.denied("That path points outside the dataset.")
        reply = files.remove(Directory(path=parent_real, access="write"), os.path.basename(target))
        if reply.get("status") != "ok":
            return reply
        trashed += 1
        _prune_empty_parents(parent_real, files_real)

    return {"status": "ok", "trashed": trashed}


def main(args=None):
    args = sys.argv[1:] if args is None else args
    try:
        if len(args) == 3 and args[0] == "trash":
            result = trash(args[1], args[2])
        elif len(args) == 3 and args[0] == "trash-files":
            payload = json.loads(sys.stdin.read() or "{}")
            rel_paths = payload.get("paths")
            if not isinstance(rel_paths, list):
                result = status.error("Expected a list of relative paths.")
            else:
                result = trash_files(args[1], args[2], rel_paths)
        else:
            result = status.error("Unknown operation.")
    except (OSError, ValueError) as error:
        result = status.failed(error)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
