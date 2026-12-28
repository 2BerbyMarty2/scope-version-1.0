"""
remove(): sends a file or folder to the operating system's own Trash / Recycle Bin.
Never a permanent delete (Rule 5) - if no trash mechanism can be found, this returns
an error instead of falling back to os.remove/shutil.rmtree.
"""

from __future__ import annotations

import os
import platform
import time

from . import status
from .commands import quote_applescript_string, quote_powershell_string, run

_TIMEOUT = 30


def _remove_macos(path):

    script = 'tell application "Finder" to delete POSIX file ' + quote_applescript_string(path)

    result = run(["osascript", "-e", script], _TIMEOUT)

    if result.ok:
        return status.ok(None)

    return status.error(
        "Couldn't send it to the Trash (Finder scripting may need to be allowed for "
        "this app in System Settings → Privacy & Security → Automation): "
        + (result.error or result.stderr or "unknown error")
    )


def _remove_windows(path):

    is_folder = os.path.isdir(path) and not os.path.islink(path)
    member = "DeleteDirectory" if is_folder else "DeleteFile"

    script = (
        "Add-Type -AssemblyName Microsoft.VisualBasic; "
        f"[Microsoft.VisualBasic.FileIO.FileSystem]::{member}("
        f"{quote_powershell_string(path)}, 'OnlyErrorDialogs', 'SendToRecycleBin')"
    )

    result = run(["powershell", "-NoProfile", "-NonInteractive", "-Command", script], _TIMEOUT)

    if result.ok:
        return status.ok(None)

    return status.error("Couldn't send it to the Recycle Bin: " + (result.error or result.stderr or "unknown error"))


def _remove_linux(path):

    result = run(["gio", "trash", path], _TIMEOUT)

    if result.ok:
        return status.ok(None)

    if result.error != "not found":
        return status.error("Couldn't send it to the trash: " + (result.error or result.stderr or "unknown error"))

    if _freedesktop_trash(path):
        return status.ok(None)

    return status.error("Couldn't find a way to send it to the trash (looked for gio). Nothing was deleted.")


def _freedesktop_trash(path):
    """
    A same-filesystem fallback for when `gio` isn't installed: the FreeDesktop.org
    Trash specification's own on-disk format, by hand.
    """

    trash_root = os.path.expanduser("~/.local/share/Trash")
    files_dir = os.path.join(trash_root, "files")
    info_dir = os.path.join(trash_root, "info")

    try:

        os.makedirs(files_dir, exist_ok=True)
        os.makedirs(info_dir, exist_ok=True)

        if os.stat(files_dir).st_dev != os.stat(os.path.dirname(path)).st_dev:
            return False

        name = os.path.basename(path)
        target = os.path.join(files_dir, name)
        info_path = os.path.join(info_dir, name + ".trashinfo")
        suffix = 1

        while os.path.lexists(target) or os.path.lexists(info_path):
            candidate = f"{name}.{suffix}"
            target = os.path.join(files_dir, candidate)
            info_path = os.path.join(info_dir, candidate + ".trashinfo")
            suffix += 1

        with open(info_path, "w", encoding="utf-8") as file:
            file.write("[Trash Info]\n")
            file.write(f"Path={path}\n")
            file.write(f"DeletionDate={time.strftime('%Y-%m-%dT%H:%M:%S')}\n")

        os.replace(path, target)

        return True

    except OSError:

        return False


class TrashMixin:

    def remove(self, directory, path):

        if not self._assert_access(directory, "write"):
            return status.denied("This directory doesn't allow writing.")

        ok, resolved = self._resolve(directory, path)

        if not ok:
            return resolved

        if not os.path.lexists(resolved):
            return status.missing("That path doesn't exist.")

        system = platform.system().lower()

        if system == "darwin":
            return _remove_macos(resolved)

        if system == "windows":
            return _remove_windows(resolved)

        return _remove_linux(resolved)
