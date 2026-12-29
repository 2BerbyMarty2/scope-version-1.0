"""python -m dataset_export check|export   (the request comes as JSON on stdin)

Prints one JSON result. While it works, progress goes to stderr as JSON lines.
"""

import json
import signal
import sys
import time

from file_manager import status

from .dataset import check, export
from .delivery import delivery_export, delivery_preview


def progress():
    last = [0.0]

    def report(phase, done, total):
        now = time.monotonic()
        if done == total or now - last[0] >= 0.2:
            last[0] = now
            print(json.dumps({"phase": phase, "done": done, "total": total}), file=sys.stderr, flush=True)

    return report


def _cancel(*_):
    # A second signal must not interrupt the clean-up that the first one started.
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    if hasattr(signal, "SIGHUP"):
        signal.signal(signal.SIGHUP, signal.SIG_IGN)
    sys.exit(1)


_cancel.cancels = True


def main():
    # A cancelled export must still remove its unfinished folder, which a plain SIGTERM would leave.
    signal.signal(signal.SIGTERM, _cancel)
    signal.signal(signal.SIGINT, _cancel)
    # Closing the server's terminal; Windows has no such signal.
    if hasattr(signal, "SIGHUP"):
        signal.signal(signal.SIGHUP, _cancel)
    [operation] = sys.argv[1:]
    request = json.load(sys.stdin)
    try:
        operations = {
            "check": check,
            "export": export,
            "delivery-preview": delivery_preview,
            "delivery-export": delivery_export,
        }
        result = operations[operation](request, progress())
    except ImportError:
        result = status.error("Install Pillow, numpy and OpenCV in the local Python environment to export.")
    except OSError as error:
        result = status.error(f"The dataset could not be written: {error.strerror or error}.")
    print(json.dumps(result))


if __name__ == "__main__":
    main()
