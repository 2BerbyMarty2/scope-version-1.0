"""
The one thing the Node server needs Python for when backing up the database, printing one JSON result:

    python -m file_manager.backup pick            the native folder dialog; null when cancelled
    python -m file_manager.backup pick-workspace  the folder of a workspace to open
    python -m file_manager.backup pick-place      a folder to make a new workspace in
    python -m file_manager.backup pick-backup     a database backup to restore (a file)
"""

import json
import sys

from . import FileManager, status

files = FileManager()


def pick():
    return files.pick_folder(title="Choose where to save the database backup")


OPERATIONS = {
    "pick": pick,
    "pick-workspace": lambda: files.pick_folder(title="Choose your S.C.O.P.E. workspace folder"),
    "pick-place": lambda: files.pick_folder(title="Choose where to make the new workspace"),
    "pick-backup": lambda: files.pick_file(title="Choose a S.C.O.P.E. database backup"),
}


def main(args=None):
    args = sys.argv[1:] if args is None else args
    try:
        operation = OPERATIONS.get(args[0]) if len(args) == 1 else None
        result = operation() if operation else status.error("Unknown operation.")
    except OSError as error:
        result = status.failed(error)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
