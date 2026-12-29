import io
import json
import unittest
from contextlib import redirect_stdout
from unittest import mock

from file_manager import backup, status


def run(*args):
    output = io.StringIO()
    with redirect_stdout(output):
        backup.main(list(args))
    return json.loads(output.getvalue())


class BackupTests(unittest.TestCase):
    # The dialog is replaced, so no real window opens.
    def test_pick_prints_what_the_folder_picker_answers(self):
        for value in ("/chosen/folder", None):
            with mock.patch.object(backup.files, "pick_folder", return_value=status.ok(value)) as picker:
                self.assertEqual(run("pick"), {"status": "ok", "value": value})
                picker.assert_called_once()

    def test_the_workspace_pickers_open_their_own_dialogs(self):
        for operation, method in (("pick-workspace", "pick_folder"), ("pick-place", "pick_folder"), ("pick-backup", "pick_file")):
            with mock.patch.object(backup.files, method, return_value=status.ok("/chosen")) as picker:
                self.assertEqual(run(operation), {"status": "ok", "value": "/chosen"})
                picker.assert_called_once()

    def test_other_operations_open_nothing(self):
        with mock.patch.object(backup.files, "pick_folder") as picker:
            self.assertEqual(run("write", "/somewhere")["status"], "error")
            picker.assert_not_called()


if __name__ == "__main__":
    unittest.main()
