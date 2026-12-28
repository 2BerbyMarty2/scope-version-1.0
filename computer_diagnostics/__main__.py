"""Print the diagnostics report as JSON:  python -m computer_diagnostics [options]"""

import argparse
import contextlib
import json
import sys

from .diagnostics import SECTION_NAMES, ComputerDiagnostics


def main(argv=None):

    parser = argparse.ArgumentParser(
        prog="python -m computer_diagnostics",
        description=(
            "Report on the computer's system, GPU, storage, network, "
            "devices, Python environment and image processing speed."
        ),
    )

    parser.add_argument(
        "--summary",
        action="store_true",
        help="print a short text summary instead of the JSON report",
    )

    parser.add_argument(
        "--plan",
        action="store_true",
        help=(
            "print what a report with these options would run, "
            "as JSON, and run none of it"
        ),
    )

    parser.add_argument(
        "--only",
        metavar="NAMES",
        help=(
            "only these sections, comma separated (the quick ones "
            "can be read first and the slow ones later): "
            + ", ".join(SECTION_NAMES)
        ),
    )

    parser.add_argument(
        "--no-benchmark",
        action="store_true",
        help="skip the image processing speed test",
    )

    parser.add_argument(
        "--inference-benchmark",
        action="store_true",
        help=(
            "time a small YOLO model on the processor and graphics "
            "card (loads them for several seconds)"
        ),
    )

    parser.add_argument(
        "--disk-of",
        metavar="FOLDER",
        action="append",
        help=(
            "also report the space on the disk that holds this "
            "folder (may be given more than once)"
        ),
    )

    parser.add_argument(
        "--cameras",
        action="store_true",
        help="also look for cameras (this switches them on briefly)",
    )

    parser.add_argument(
        "--private",
        action="store_true",
        help=(
            "include the host name, user name, home directory path "
            "and IP addresses"
        ),
    )

    parser.add_argument(
        "--raw",
        action="store_true",
        help=(
            "include long raw text (OpenCV's build information) "
            "and macOS's internal system volumes"
        ),
    )

    parser.add_argument(
        "--output",
        metavar="FILE",
        help="write the JSON to this file instead of printing it",
    )

    arguments = parser.parse_args(argv)

    sections = (
        [
            name.strip()
            for name in arguments.only.split(",")
            if name.strip()
        ]
        if arguments.only
        else None
    )

    options = {
        "include_benchmark": not arguments.no_benchmark,
        "include_cameras": arguments.cameras,
        "include_private": arguments.private,
        "include_raw": arguments.raw,
        "sections": sections,
        "disk_paths": arguments.disk_of,
        "include_inference_benchmark": arguments.inference_benchmark,
    }

    diagnostics = ComputerDiagnostics()

    try:

        # Whatever a library prints while it is probed goes to stderr,
        # so that stdout holds the report and nothing else.
        with contextlib.redirect_stdout(sys.stderr):

            if arguments.plan:

                document = diagnostics.plan(**options)

            else:

                diagnostics.full_report(**options)

                document = diagnostics.results

    except ValueError as error:

        parser.error(str(error))

    if arguments.summary and not arguments.plan:

        print(diagnostics.summary())

        return 0

    text = json.dumps(
        document,
        indent=2,
        default=str
    )

    if arguments.output:

        with open(
            arguments.output,
            "w",
            encoding="utf-8"
        ) as file:

            file.write(text + "\n")

        return 0

    print(text)

    return 0


if __name__ == "__main__":

    sys.exit(main())
