"""
file_manager: browsing and managing directories the app has been given access to.

Read file_manager/README.md before changing this package (rules, file map, method
table, known gaps). Users only interact with FileManager and Directory:

    from file_manager import Directory, FileManager

    fm = FileManager()
    photos = Directory(path="~/Pictures/dataset", access="read")
    fm.list(photos, "")
"""

from .browsing import BrowsingMixin
from .desktop import DesktopMixin
from .paths import Directory, DirectoryAccess, PathSafetyMixin, is_full_path
from .trash import TrashMixin
from .writing import WritingMixin


class FileManager(
    PathSafetyMixin,
    BrowsingMixin,
    WritingMixin,
    TrashMixin,
    DesktopMixin,
):
    """
    Reads and changes files inside directories the app has been given access to.

    All functionality is divided into separate modules, while users interact with
    one FileManager class (the same split as the vision package).

    Every public method takes a Directory and a path relative to it, and returns a
    status dict instead of raising for anything a caller has to expect: {"status":
    "ok", "value": ...} or {"status": "missing" | "denied" | "conflict" | "error",
    "message": "..."}. See status.py.
    """

    pass


__all__ = [
    "FileManager",
    "Directory",
    "DirectoryAccess",
    "is_full_path",
]


__version__ = "0.1.0"
