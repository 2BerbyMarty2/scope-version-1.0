"""
Run an external program the one safe way: a fixed list of arguments,
no shell, a timeout, and an answer that says whether it worked.

Older code returned stdout, or stderr when there was no stdout, so an
error message could be mistaken for a result. Here "it worked" is its own
field and error text is only ever an error.
"""

import subprocess
import time
from dataclasses import dataclass


@dataclass(frozen=True)
class CommandResult:

    # It ran and exited with code 0.
    ok: bool

    stdout: str = ""

    stderr: str = ""

    # Why it did not work: "not found", "timed out after 10 s", "exit code 1".
    error: str | None = None

    @property
    def text(self):
        """stdout without the blank space around it."""

        return self.stdout.strip()


def run(command, timeout=10):
    """Run a fixed argument list. Never pass a string, and never build one from user input."""

    if isinstance(command, str):

        raise TypeError(
            "command must be a list of arguments, not a string"
        )

    try:

        done = subprocess.run(
            command,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )

    except FileNotFoundError:

        return CommandResult(
            ok=False,
            error="not found",
        )

    except subprocess.TimeoutExpired:

        return CommandResult(
            ok=False,
            error=f"timed out after {timeout} s",
        )

    except OSError as error:

        return CommandResult(
            ok=False,
            error=str(error),
        )

    return CommandResult(
        ok=done.returncode == 0,
        stdout=done.stdout or "",
        stderr=done.stderr or "",
        error=(
            None
            if done.returncode == 0
            else f"exit code {done.returncode}"
        ),
    )


# Two sections often ask the same question (the display list and the
# graphics card list both come from system_profiler), so an answer is
# reused for a few seconds.
_cache = {}


def run_cached(command, timeout=10, ttl=10):

    key = tuple(command)

    now = time.monotonic()

    if key in _cache:

        stored_at, result = _cache[key]

        if now - stored_at < ttl:

            return result

    result = run(command, timeout)

    _cache[key] = (now, result)

    return result


def clear_cache():

    _cache.clear()
