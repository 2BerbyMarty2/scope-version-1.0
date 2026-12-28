"""python -m dataset_export check|export   (the request comes as JSON on stdin)

Prints one JSON result. While it works, progress goes to stderr as JSON lines.
"""

import json
import signal
import sys
import time

from file_manager import status

from .dataset import check, export


def progress():
    last = [0.0]

    def report(phase, done, total):
        now = time.monotonic()
        if done == total or now - last[0] >= 0.2:
            last[0] = now
            print(json.dumps({"phase": phase, "done": done, "total": total}), file=sys.stderr, flush=True)

    return report


def main():
    # A cancelled export must still remove its unfinished folder, which a plain SIGTERM would leave.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
    [operation] = sys.argv[1:]
    request = json.load(sys.stdin)
    try:
        result = {"check": check, "export": export}[operation](request, progress())
    except ImportError:
        result = status.error("Install Pillow, numpy and OpenCV in the local Python environment to export.")
    except OSError as error:
        result = status.error(f"The dataset could not be written: {error.strerror or error}.")
    print(json.dumps(result))


if __name__ == "__main__":
    main()
