"""
Path safety: the only way any method in this package touches a path on disk.

Every public method is given a Directory (a path the user assigned, and what the
project may do with it) and a path relative to it, never a full path built by the
caller. `_resolve` turns the two into a real, safe absolute path, or refuses it;
`_assert_access` checks the access rule. See README.md's Rules 1 and 2 - a test in
tests/test_file_manager.py guards each one.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from typing import Literal

from . import status

DirectoryAccess = Literal["read", "write", "both"]


@dataclass(frozen=True)
class Directory:
    """
    A directory the user assigned, and what the project may do with it: 'read'
    (take data from it), 'write' (save results to it) or 'both'.

    No id: which project remembers this directory, and under what id, is the
    browser/Node side's business, not this package's - it only ever needs a path
    and an access level to do its job.
    """

    path: str
    access: DirectoryAccess


# A full path: starts at the root ("/"), the home folder ("~"), a Windows drive
# ("C:\") or a network share ("\\server\..."). The same shape
# client/src/data/directories.ts's isFullPath checks, reimplemented here so this
# package stays independent of client/.
_FULL_PATH = re.compile(r"^(~([\\/]|$)|/|[A-Za-z]:[\\/]|\\\\)")


def is_full_path(path):

    return bool(_FULL_PATH.match(path))


class PathSafetyMixin:

    def _resolve(self, directory, relative_path):
        """
        The real, safe absolute path for `relative_path` inside `directory`.

        Returns (True, absolute_path) on success, or (False, status_dict) - a
        missing / denied / error envelope from status.py - otherwise, so a caller
        can write:

            ok, resolved = self._resolve(directory, path)
            if not ok:
                return resolved
        """

        if "\0" in relative_path:

            return False, status.denied("The path contains a character that isn't allowed.")

        if os.path.isabs(relative_path) or is_full_path(relative_path):

            return False, status.denied("The path has to be relative to the directory, not a full path.")

        if relative_path.startswith("~"):

            return False, status.denied("The path can't start with ~.")

        if not is_full_path(directory.path):

            return False, status.error("The directory's own path isn't a full path.")

        expanded = os.path.expanduser(directory.path)

        if not os.path.exists(expanded):

            return False, status.missing("That directory doesn't exist any more.")

        base = os.path.realpath(expanded)

        if not os.path.isdir(base):

            return False, status.error("That path is a file, not a directory.")

        # realpath resolves symlinks in whatever part of the joined path already
        # exists, and leaves the rest alone - so this also covers a target that
        # doesn't exist yet, with no need to walk up to an existing ancestor by hand.
        candidate = os.path.realpath(os.path.join(base, relative_path))

        if os.path.commonpath([base, candidate]) != base:

            return False, status.denied("That path leads outside the assigned directory.")

        return True, candidate

    def _assert_access(self, directory, mode):
        """True if `directory.access` allows `mode` ("read" or "write"). No exceptions: see Rule 2."""

        return directory.access == "both" or directory.access == mode
