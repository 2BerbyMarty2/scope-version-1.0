"""
Talking to the desktop directly: showing something in Finder/Explorer/the file
manager, and asking the user to pick a folder or a file with the operating system's
own dialog. Neither reads nor writes file content, so neither needs an access check.
"""

from __future__ import annotations

import os
import platform

from . import status
from .commands import quote_applescript_string, quote_powershell_string, run

# The picker waits on a human, unlike every other program this package runs.
_PICK_TIMEOUT = 600


def _reveal_macos(path):

    result = run(["open", "-R", path], 10)

    if result.ok:
        return status.ok(None)

    return status.error("Couldn't open it there: " + (result.error or result.stderr or "unknown error"))


def _reveal_windows(path):

    result = run(["explorer", f"/select,{path}"], 10)

    # explorer.exe is known to exit non-zero even when it worked; only "not found" is a real error.
    if result.error == "not found":
        return status.error("Couldn't open it there: " + result.error)

    return status.ok(None)


def _reveal_linux(path):

    result = run(["xdg-open", os.path.dirname(path)], 10)

    if result.ok:
        return status.ok(None)

    return status.error("Couldn't open the folder: " + (result.error or result.stderr or "unknown error"))


def _pick_macos(initial_path, title):

    script = "choose folder"

    if initial_path:
        script += f" default location (POSIX file {quote_applescript_string(initial_path)})"

    if title:
        script += f" with prompt {quote_applescript_string(title)}"

    script = f"POSIX path of ({script})"

    result = run(["osascript", "-e", script], _PICK_TIMEOUT)

    if result.ok:
        return status.ok(result.text or None)

    # AppleScript's "user canceled" error carries code -128.
    if "-128" in (result.stderr or "") or "-128" in (result.error or ""):
        return status.ok(None)

    return status.error("Couldn't open the folder picker: " + (result.error or result.stderr or "unknown error"))


def _pick_windows(initial_path, title):

    lines = [
        "Add-Type -AssemblyName System.Windows.Forms",
        "$dialog = New-Object System.Windows.Forms.FolderBrowserDialog",
    ]

    if title:
        lines.append(f"$dialog.Description = {quote_powershell_string(title)}")

    if initial_path:
        lines.append(f"$dialog.SelectedPath = {quote_powershell_string(initial_path)}")

    lines.append("if ($dialog.ShowDialog() -eq 'OK') { Write-Output $dialog.SelectedPath }")

    script = "; ".join(lines)

    result = run(["powershell", "-NoProfile", "-NonInteractive", "-STA", "-Command", script], _PICK_TIMEOUT)

    if not result.ok:
        return status.error("Couldn't open the folder picker: " + (result.error or result.stderr or "unknown error"))

    # Canceling the dialog means the script writes nothing.
    return status.ok(result.text or None)


def _pick_linux(initial_path, title):

    args = ["zenity", "--file-selection", "--directory"]

    if title:
        args += ["--title", title]

    if initial_path:
        args += ["--filename", initial_path]

    result = run(args, _PICK_TIMEOUT)

    if result.ok:
        return status.ok(result.text or None)

    if result.error == "exit code 1":
        # zenity's own "canceled" exit code.
        return status.ok(None)

    if result.error != "not found":
        return status.error("Couldn't open the folder picker: " + (result.error or result.stderr or "unknown error"))

    args = ["kdialog", "--getexistingdirectory", initial_path or os.path.expanduser("~")]

    if title:
        args += ["--title", title]

    result = run(args, _PICK_TIMEOUT)

    if result.ok:
        return status.ok(result.text or None)

    if result.error == "exit code 1":
        return status.ok(None)

    if result.error == "not found":
        return status.missing("No folder-picker program was found (looked for zenity, kdialog). Type the path instead.")

    return status.error("Couldn't open the folder picker: " + (result.error or result.stderr or "unknown error"))


def _pick_file_macos(initial_path, title):

    script = "choose file"

    if initial_path:
        script += f" default location (POSIX file {quote_applescript_string(initial_path)})"

    if title:
        script += f" with prompt {quote_applescript_string(title)}"

    script = f"POSIX path of ({script})"

    result = run(["osascript", "-e", script], _PICK_TIMEOUT)

    if result.ok:
        return status.ok(result.text or None)

    # AppleScript's "user canceled" error carries code -128.
    if "-128" in (result.stderr or "") or "-128" in (result.error or ""):
        return status.ok(None)

    return status.error("Couldn't open the file picker: " + (result.error or result.stderr or "unknown error"))


def _pick_file_windows(initial_path, title):

    lines = [
        "Add-Type -AssemblyName System.Windows.Forms",
        "$dialog = New-Object System.Windows.Forms.OpenFileDialog",
    ]

    if title:
        lines.append(f"$dialog.Title = {quote_powershell_string(title)}")

    if initial_path:
        lines.append(f"$dialog.InitialDirectory = {quote_powershell_string(initial_path)}")

    lines.append("if ($dialog.ShowDialog() -eq 'OK') { Write-Output $dialog.FileName }")

    script = "; ".join(lines)

    result = run(["powershell", "-NoProfile", "-NonInteractive", "-STA", "-Command", script], _PICK_TIMEOUT)

    if not result.ok:
        return status.error("Couldn't open the file picker: " + (result.error or result.stderr or "unknown error"))

    return status.ok(result.text or None)


def _pick_file_linux(initial_path, title):

    args = ["zenity", "--file-selection"]

    if title:
        args += ["--title", title]

    if initial_path:
        # The trailing slash makes zenity open the folder rather than preselect its name.
        args += ["--filename", os.path.join(initial_path, "")]

    result = run(args, _PICK_TIMEOUT)

    if result.ok:
        return status.ok(result.text or None)

    if result.error == "exit code 1":
        return status.ok(None)

    if result.error != "not found":
        return status.error("Couldn't open the file picker: " + (result.error or result.stderr or "unknown error"))

    args = ["kdialog", "--getopenfilename", initial_path or os.path.expanduser("~")]

    if title:
        args += ["--title", title]

    result = run(args, _PICK_TIMEOUT)

    if result.ok:
        return status.ok(result.text or None)

    if result.error == "exit code 1":
        return status.ok(None)

    if result.error == "not found":
        return status.missing("No file-picker program was found (looked for zenity, kdialog).")

    return status.error("Couldn't open the file picker: " + (result.error or result.stderr or "unknown error"))


class DesktopMixin:

    def reveal(self, directory, path):

        ok, resolved = self._resolve(directory, path)

        if not ok:
            return resolved

        if not os.path.lexists(resolved):
            return status.missing("That path doesn't exist.")

        system = platform.system().lower()

        if system == "darwin":
            return _reveal_macos(resolved)

        if system == "windows":
            return _reveal_windows(resolved)

        return _reveal_linux(resolved)

    def pick_folder(self, initial_path=None, title=None):

        system = platform.system().lower()

        if system == "darwin":
            return _pick_macos(initial_path, title)

        if system == "windows":
            return _pick_windows(initial_path, title)

        return _pick_linux(initial_path, title)

    def pick_file(self, initial_path=None, title=None):

        system = platform.system().lower()

        if system == "darwin":
            return _pick_file_macos(initial_path, title)

        if system == "windows":
            return _pick_file_windows(initial_path, title)

        return _pick_file_linux(initial_path, title)
