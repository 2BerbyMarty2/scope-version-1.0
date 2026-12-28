"""
The two things the Node server needs Python for when managing model files, printing one JSON result:

    python -m file_manager.model_files pick                        the native file dialog
    python -m file_manager.model_files trash <models folder> <id>  send one model's folder to the Trash
"""

import json
import os
import re
import sys

from . import Directory, FileManager, is_full_path, status

MODEL_ID = re.compile(r"[a-z0-9][a-z0-9._-]{0,79}")
files = FileManager()


def pick():
    return files.pick_file(title="Choose the model weights (.pt) to import")


def trash(models_dir, model_id):
    if not MODEL_ID.fullmatch(model_id) or not is_full_path(models_dir):
        return status.denied("That is not a model folder.")
    folder = os.path.join(models_dir, model_id)
    if not os.path.lexists(folder):
        return status.missing("This model is not in the models folder.")
    # A link could lead to another model, or anywhere else.
    if os.path.islink(folder) or not os.path.isdir(folder):
        return status.denied("That is not a model folder.")
    return files.remove(Directory(path=models_dir, access="write"), model_id)


def main(args=None):
    args = sys.argv[1:] if args is None else args
    try:
        if args == ["pick"]:
            result = pick()
        elif len(args) == 3 and args[0] == "trash":
            result = trash(args[1], args[2])
        else:
            result = status.error("Unknown operation.")
    except OSError as error:
        result = status.failed(error)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
