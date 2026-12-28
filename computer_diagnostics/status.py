"""
How a section of the report says what happened.

A reader (the Device tab, for one) should be able to tell apart four cases
without looking at the shape of the data:

    ok        it was read: the result is under "value"
    missing   it can't be read here (a package or tool it needs is not
              there, or the operating system has nothing to read)
    error     it was tried and raised: "message" says what
    skipped   it was not tried on purpose (cameras, the speed test)

Every one also has "elapsed_ms" when it was run.
"""

# Changes when the shape of the report changes in a way a reader has to know about.
SCHEMA_VERSION = 1


class Unavailable(Exception):
    """
    Raised by a section that cannot be read on this computer: a package
    or tool it needs is missing, or there is nothing to read. The message
    is shown to the user, so say what is missing.
    """


def ok(value, elapsed_ms=None):

    return _with_time(
        {
            "status": "ok",
            "value": value,
        },
        elapsed_ms
    )


def missing(message, elapsed_ms=None):

    return _with_time(
        {
            "status": "missing",
            "message": message,
        },
        elapsed_ms
    )


def failed(error, elapsed_ms=None):

    return _with_time(
        {
            "status": "error",
            "message": f"{type(error).__name__}: {error}",
        },
        elapsed_ms
    )


def skipped(message):

    return {
        "status": "skipped",
        "message": message,
    }


def _with_time(envelope, elapsed_ms):

    if elapsed_ms is not None:

        envelope["elapsed_ms"] = elapsed_ms

    return envelope
