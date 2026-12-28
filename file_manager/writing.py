"""
Changing what's on disk: everything here needs write access (Rule 2), never
overwrites without being asked (Rule 3), and `write_file` writes atomically (Rule 4).
"""

from __future__ import annotations

import errno
import json
import os
import shutil
import tempfile

from . import status


class WritingMixin:

    def create_folder(self, directory, path):

        if not self._assert_access(directory, "write"):
            return status.denied("This directory doesn't allow writing.")

        ok, resolved = self._resolve(directory, path)

        if not ok:
            return resolved

        if os.path.isfile(resolved):
            return status.conflict("A file already exists at that path.")

        try:
            os.makedirs(resolved, exist_ok=True)
        except OSError as error:
            return status.failed(error)

        return status.ok(None)

    def write_file(self, directory, path, data, overwrite=False):

        if not self._assert_access(directory, "write"):
            return status.denied("This directory doesn't allow writing.")

        ok, resolved = self._resolve(directory, path)

        if not ok:
            return resolved

        parent = os.path.dirname(resolved)

        if not os.path.isdir(parent):
            return status.missing("The folder to save it in doesn't exist.")

        if not overwrite and os.path.lexists(resolved):
            return status.conflict("That file already exists.")

        # Written to a temp file in the same folder, then renamed over the target
        # (Rule 4): the rename is on one filesystem, so it can't leave a half-written file.
        descriptor, temp_path = tempfile.mkstemp(prefix=".scope-tmp-", dir=parent)

        try:

            with os.fdopen(descriptor, "wb") as file:
                file.write(data)

            os.replace(temp_path, resolved)

        except OSError as error:

            try:
                os.remove(temp_path)
            except OSError:
                pass

            return status.failed(error)

        return status.ok(None)

    def write_json(self, directory, path, value, overwrite=False):

        data = json.dumps(value, indent=2, default=str).encode("utf-8")

        return self.write_file(directory, path, data, overwrite=overwrite)

    def rename(self, directory, path, new_name):

        if not self._assert_access(directory, "write"):
            return status.denied("This directory doesn't allow writing.")

        if "/" in new_name or "\\" in new_name:
            return status.denied("The new name can't contain a path separator.")

        ok, resolved = self._resolve(directory, path)

        if not ok:
            return resolved

        if not os.path.lexists(resolved):
            return status.missing("That path doesn't exist.")

        target = os.path.join(os.path.dirname(resolved), new_name)

        if os.path.lexists(target):
            return status.conflict("Something already has that name.")

        try:
            os.replace(resolved, target)
        except OSError as error:
            return status.failed(error)

        return status.ok(None)

    def move(self, directory, path, to_path, overwrite=False):

        return self._move_or_copy(directory, path, to_path, overwrite, copy=False)

    def copy(self, directory, path, to_path, overwrite=False):

        return self._move_or_copy(directory, path, to_path, overwrite, copy=True)

    def _move_or_copy(self, directory, path, to_path, overwrite, copy):
        """Shared by move() and copy(): both stay within one Directory for now."""

        if not self._assert_access(directory, "write"):
            return status.denied("This directory doesn't allow writing.")

        ok, source = self._resolve(directory, path)

        if not ok:
            return source

        ok, target = self._resolve(directory, to_path)

        if not ok:
            return target

        if not os.path.lexists(source):
            return status.missing("That path doesn't exist.")

        target_exists = os.path.lexists(target)

        if target_exists and not overwrite:
            return status.conflict("Something already exists at the destination.")

        if not os.path.isdir(os.path.dirname(target)):
            return status.missing("The destination folder doesn't exist.")

        try:

            # A file target is overwritten in place by copy2/replace below; only a
            # folder target needs clearing first (rename/copytree refuse a non-empty one).
            if target_exists and os.path.isdir(target) and not os.path.islink(target):
                shutil.rmtree(target)

            source_is_dir = os.path.isdir(source) and not os.path.islink(source)

            if copy:

                if source_is_dir:
                    shutil.copytree(source, target)
                else:
                    shutil.copy2(source, target)

            else:

                try:
                    os.replace(source, target)
                except OSError as error:

                    if error.errno != errno.EXDEV:
                        raise

                    # Different filesystems: os.replace can't do it in one step.
                    if source_is_dir:
                        shutil.copytree(source, target)
                        shutil.rmtree(source)
                    else:
                        shutil.copy2(source, target)
                        os.remove(source)

        except OSError as error:

            return status.failed(error)

        return status.ok(None)
