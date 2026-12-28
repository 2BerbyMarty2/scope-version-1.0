"""
The one thing the Node server needs Python for when deleting training runs, printing one JSON result:

    python -m file_manager.run_files trash <runs folder> <run id>    send one run's folder to the Trash
"""

import json
import os
import re
import sys

from . import Directory, FileManager, is_full_path, status

RUN_ID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
files = FileManager()


def trash(runs_dir, run_id):
    if not RUN_ID.fullmatch(run_id) or not is_full_path(runs_dir):
        return status.denied("That is not a run folder.")
    folder = os.path.join(runs_dir, run_id)
    if not os.path.lexists(folder):
        return status.missing("This run has no folder.")
    # A link could lead to another run, or anywhere else.
    if os.path.islink(folder) or not os.path.isdir(folder):
        return status.denied("That is not a run folder.")
    return files.remove(Directory(path=runs_dir, access="write"), run_id)


def main(args=None):
    args = sys.argv[1:] if args is None else args
    try:
        if len(args) == 3 and args[0] == "trash":
            result = trash(args[1], args[2])
        else:
            result = status.error("Unknown operation.")
    except OSError as error:
        result = status.failed(error)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
