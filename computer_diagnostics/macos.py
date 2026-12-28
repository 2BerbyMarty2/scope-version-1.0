"""What system_profiler says about graphics cards and displays, as data."""

import json

from .commands import run_cached
from .status import Unavailable


def display_entries():
    """
    The SPDisplaysDataType entries: one per graphics card, each with the
    displays plugged into it under "spdisplays_ndrvs".

    The raw entries carry serial numbers and product ids, so readers of
    this must pick out only the fields they need and never pass an entry
    on whole.

    Raises Unavailable when system_profiler is not there or fails.
    """

    answer = run_cached(
        [
            "system_profiler",
            "SPDisplaysDataType",
            "-json",
        ]
    )

    if not answer.ok:

        raise Unavailable(
            f"system_profiler {answer.error}"
        )

    try:

        entries = json.loads(
            answer.stdout
        )["SPDisplaysDataType"]

    except (ValueError, KeyError, TypeError):

        raise Unavailable(
            "system_profiler gave output that could not be read"
        )

    if not isinstance(entries, list):

        raise Unavailable(
            "system_profiler gave output that could not be read"
        )

    return entries
