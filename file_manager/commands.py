"""
Run an external program the one safe way: a fixed list of arguments, no shell, a
timeout, and an answer that says whether it worked (Rule 6). Copied from
computer_diagnostics/commands.py's contract on purpose rather than imported: this
package stays independent of computer_diagnostics, the same way vision is
independent of it too.

Also holds the two tiny string-escaping helpers trash.py and desktop.py both need,
since both are about safely building the one script argument passed to osascript or
powershell.
"""

import subprocess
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


def quote_applescript_string(text):
    """A double-quoted AppleScript string literal holding `text`."""

    escaped = text.replace("\\", "\\\\").replace('"', '\\"')

    return f'"{escaped}"'


def quote_powershell_string(text):
    """A single-quoted PowerShell string literal holding `text`."""

    return "'" + text.replace("'", "''") + "'"
