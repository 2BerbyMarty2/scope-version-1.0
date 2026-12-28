"""
The one thing the Node server needs Python for when backing up the database, printing one JSON result:

    python -m file_manager.backup pick    the native folder dialog; null when cancelled
"""

import json
import sys

from . import FileManager, status

files = FileManager()


def pick():
    return files.pick_folder(title="Choose where to save the database backup")


def main(args=None):
    args = sys.argv[1:] if args is None else args
    try:
        result = pick() if args == ["pick"] else status.error("Unknown operation.")
    except OSError as error:
        result = status.failed(error)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
