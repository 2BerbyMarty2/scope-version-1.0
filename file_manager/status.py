"""
How a method says what happened: one of five statuses, instead of raising for
anything a caller has to expect. See file_manager/README.md's Rules.

    ok        it worked: the answer is under "value"
    missing   the thing, or an ancestor of it, isn't there
    denied    the access rule refused it, or a path escape was caught
    conflict  the destination already exists and overwriting wasn't asked for
    error     it was tried and failed unexpectedly

A real programming mistake (a bad argument type, an unknown access value) still
raises; these five are for conditions every caller has to handle, not a catch-all.
"""


def ok(value):

    return {"status": "ok", "value": value}


def missing(message):

    return {"status": "missing", "message": message}


def denied(message):

    return {"status": "denied", "message": message}


def conflict(message):

    return {"status": "conflict", "message": message}


def error(message):

    return {"status": "error", "message": message}


def failed(exception):
    """`error`, but built from a caught exception instead of a message already in words."""

    return error(f"{type(exception).__name__}: {exception}")
