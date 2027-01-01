"""Tests for the file_manager package (paths, browsing, writing, trash, desktop).

Run from the repository root:   .venv/bin/python -m unittest discover -s file_manager/tests -t . -v

Path/browsing/writing tests run against a real temporary directory (this repo's
existing precedent for exercising real filesystem behaviour); the OS-command methods
(remove, reveal, pick_folder, pick_file) are tested with mock.patch on commands.run and
platform.system, the same way computer_diagnostics/tests/test_diagnostics.py fakes
its own OS-command sections.
"""

from __future__ import annotations

import errno
import os
import tempfile
import unittest
from unittest import mock

import file_manager.trash
from file_manager import Directory, FileManager, model_files, project_images
from file_manager.commands import CommandResult


def not_found():
    return CommandResult(ok=False, error="not found")


class WithTempDirectory(unittest.TestCase):
    """A real, empty temp folder plus a FileManager for each test."""

    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        # Realpath'd once here: on macOS /tmp (so TemporaryDirectory's own path) is a
        # symlink into /private, and _resolve always returns realpaths, so comparing
        # against the raw name would fail these tests for a reason that has nothing
        # to do with the code under test.
        self.tmp = os.path.realpath(self._temp.name)
        self.addCleanup(self._temp.cleanup)
        self.fm = FileManager()
        self.directory = Directory(path=self.tmp, access="both")

    def path(self, *parts):
        return os.path.join(self.tmp, *parts)

    def write(self, relative, content=b"hi"):
        full = self.path(relative)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "wb") as file:
            file.write(content)
        return full


class Resolve(WithTempDirectory):

    def test_accepts_a_normal_nested_path(self):
        self.write("sub/file.txt")
        ok, resolved = self.fm._resolve(self.directory, "sub/file.txt")
        self.assertTrue(ok)
        self.assertEqual(resolved, os.path.realpath(self.path("sub/file.txt")))

    def test_resolves_a_path_that_does_not_exist_yet(self):
        ok, resolved = self.fm._resolve(self.directory, "not-there-yet/file.txt")
        self.assertTrue(ok)
        self.assertEqual(resolved, self.path("not-there-yet/file.txt"))

    def test_rejects_a_dot_dot_escape(self):
        ok, result = self.fm._resolve(self.directory, "../outside.txt")
        self.assertFalse(ok)
        self.assertEqual(result["status"], "denied")

    def test_rejects_an_absolute_relative_path(self):
        ok, result = self.fm._resolve(self.directory, "/etc/passwd")
        self.assertFalse(ok)
        self.assertEqual(result["status"], "denied")

    def test_rejects_a_nul_byte(self):
        ok, result = self.fm._resolve(self.directory, "a\0b")
        self.assertFalse(ok)
        self.assertEqual(result["status"], "denied")

    def test_rejects_a_leading_tilde(self):
        ok, result = self.fm._resolve(self.directory, "~root/file.txt")
        self.assertFalse(ok)
        self.assertEqual(result["status"], "denied")

    def test_rejects_a_symlink_that_leads_outside_the_directory(self):
        with tempfile.TemporaryDirectory() as outside:
            target = os.path.join(outside, "secret.txt")
            with open(target, "w") as file:
                file.write("shh")
            os.symlink(target, self.path("escape"))
            ok, result = self.fm._resolve(self.directory, "escape")
            self.assertFalse(ok)
            self.assertEqual(result["status"], "denied")

    def test_accepts_a_symlink_that_stays_inside_the_directory(self):
        self.write("real.txt")
        os.symlink(self.path("real.txt"), self.path("link"))
        ok, resolved = self.fm._resolve(self.directory, "link")
        self.assertTrue(ok)
        self.assertEqual(resolved, os.path.realpath(self.path("real.txt")))

    def test_reports_missing_when_the_directory_itself_is_gone(self):
        gone = Directory(path=self.path("nope"), access="both")
        ok, result = self.fm._resolve(gone, "file.txt")
        self.assertFalse(ok)
        self.assertEqual(result["status"], "missing")

    def test_reports_error_when_the_directory_path_is_a_file(self):
        self.write("afile.txt")
        as_file = Directory(path=self.path("afile.txt"), access="both")
        ok, result = self.fm._resolve(as_file, "anything")
        self.assertFalse(ok)
        self.assertEqual(result["status"], "error")


class Access(WithTempDirectory):

    def test_a_read_only_directory_denies_every_write_method(self):
        directory = Directory(path=self.tmp, access="read")
        self.assertEqual(self.fm.create_folder(directory, "sub")["status"], "denied")
        self.assertEqual(self.fm.write_file(directory, "new.txt", b"x")["status"], "denied")
        self.assertFalse(os.path.exists(self.path("new.txt")))

    def test_a_write_only_directory_denies_every_read_method_including_list_and_summary(self):
        self.write("a.txt")
        directory = Directory(path=self.tmp, access="write")
        self.assertEqual(self.fm.list(directory, "")["status"], "denied")
        self.assertEqual(self.fm.stat(directory, "a.txt")["status"], "denied")
        self.assertEqual(self.fm.folder_summary(directory, "")["status"], "denied")
        self.assertEqual(self.fm.read_text(directory, "a.txt")["status"], "denied")

    def test_a_both_directory_allows_reading_and_writing(self):
        directory = Directory(path=self.tmp, access="both")
        self.assertEqual(self.fm.create_folder(directory, "sub")["status"], "ok")
        self.assertEqual(self.fm.list(directory, "")["status"], "ok")


class Browsing(WithTempDirectory):

    def test_list_reports_kind_size_and_name(self):
        self.write("a.txt", b"1234")
        os.makedirs(self.path("sub"))
        result = self.fm.list(self.directory, "")
        self.assertEqual(result["status"], "ok")
        by_name = {entry["name"]: entry for entry in result["value"]}
        self.assertEqual(by_name["a.txt"]["kind"], "file")
        self.assertEqual(by_name["a.txt"]["size_bytes"], 4)
        self.assertEqual(by_name["a.txt"]["extension"], "txt")
        self.assertEqual(by_name["sub"]["kind"], "directory")
        self.assertIsNone(by_name["sub"]["size_bytes"])

    def test_list_of_an_empty_folder_is_an_empty_list(self):
        result = self.fm.list(self.directory, "")
        self.assertEqual(result, {"status": "ok", "value": []})

    def test_list_reports_missing_for_a_path_that_is_not_there(self):
        self.assertEqual(self.fm.list(self.directory, "nope")["status"], "missing")

    def test_stat_reports_missing_for_a_path_that_is_not_there(self):
        self.assertEqual(self.fm.stat(self.directory, "nope.txt")["status"], "missing")

    def test_exists_reports_false_rather_than_missing(self):
        result = self.fm.exists(self.directory, "nope.txt")
        self.assertEqual(result, {"status": "ok", "value": False})
        self.write("here.txt")
        self.assertEqual(self.fm.exists(self.directory, "here.txt"), {"status": "ok", "value": True})

    def test_walk_finds_nested_files(self):
        self.write("a/b/c.txt")
        result = self.fm.walk(self.directory, "")
        self.assertEqual(result["status"], "ok")
        names = {entry["path"] for entry in result["value"]["entries"]}
        self.assertIn("a", names)
        self.assertIn("a/b", names)
        self.assertIn("a/b/c.txt", names)
        self.assertFalse(result["value"]["truncated"])

    def test_walk_stops_at_max_depth(self):
        self.write("1/2/3/4/deep.txt")
        result = self.fm.walk(self.directory, "", max_depth=1)
        names = {entry["path"] for entry in result["value"]["entries"]}
        self.assertIn("1", names)
        self.assertIn("1/2", names)
        self.assertNotIn("1/2/3", names)

    def test_walk_truncates_at_max_entries(self):
        for i in range(10):
            self.write(f"file{i}.txt")
        result = self.fm.walk(self.directory, "", max_entries=3)
        self.assertTrue(result["value"]["truncated"])
        self.assertEqual(len(result["value"]["entries"]), 3)

    def test_walk_never_follows_a_symlink_that_leads_outside(self):
        with tempfile.TemporaryDirectory() as outside:
            with open(os.path.join(outside, "secret.txt"), "w") as file:
                file.write("shh")
            os.symlink(outside, self.path("escape_dir"))
            result = self.fm.walk(self.directory, "")
            names = {entry["path"] for entry in result["value"]["entries"]}
            self.assertIn("escape_dir", names)
            self.assertNotIn("escape_dir/secret.txt", names)

    def test_walk_terminates_on_a_symlink_cycle(self):
        os.makedirs(self.path("loop"))
        os.symlink(self.path("loop"), self.path("loop/back-to-self"))
        result = self.fm.walk(self.directory, "")
        self.assertEqual(result["status"], "ok")

    def test_search_matches_case_insensitively_and_caps_results(self):
        self.write("Report.TXT")
        self.write("other.csv")
        result = self.fm.search(self.directory, "", "report")
        self.assertEqual([e["name"] for e in result["value"]["entries"]], ["Report.TXT"])
        self.assertFalse(result["value"]["truncated"])

    def test_search_with_no_matches_is_ok_not_missing(self):
        self.write("a.txt")
        result = self.fm.search(self.directory, "", "zzz-nothing-matches")
        self.assertEqual(result, {"status": "ok", "value": {"entries": [], "truncated": False}})

    def test_search_caps_at_max_results(self):
        for i in range(5):
            self.write(f"match{i}.txt")
        result = self.fm.search(self.directory, "", "match", max_results=2)
        self.assertEqual(len(result["value"]["entries"]), 2)
        self.assertTrue(result["value"]["truncated"])

    def test_folder_summary_counts_files_folders_and_extensions(self):
        self.write("a.txt", b"12")
        self.write("b.txt", b"1234")
        os.makedirs(self.path("sub"))
        result = self.fm.folder_summary(self.directory, "")
        self.assertEqual(result["status"], "ok")
        value = result["value"]
        self.assertEqual(value["file_count"], 2)
        self.assertEqual(value["folder_count"], 1)
        self.assertEqual(value["total_size_bytes"], 6)
        self.assertEqual(value["by_extension"]["txt"], {"count": 2, "size_bytes": 6})

    def test_read_bytes_reads_the_whole_file_with_no_range(self):
        self.write("a.bin", b"0123456789")
        result = self.fm.read_bytes(self.directory, "a.bin")
        self.assertEqual(result["value"]["data"], b"0123456789")
        self.assertIsNone(result["value"]["range"])
        self.assertTrue(result["value"]["range_satisfiable"])

    def test_read_bytes_serves_a_valid_range(self):
        self.write("a.bin", b"0123456789")
        result = self.fm.read_bytes(self.directory, "a.bin", start=2, end=4)
        self.assertEqual(result["value"]["data"], b"234")
        self.assertEqual(result["value"]["range"], {"start": 2, "end": 4})

    def test_read_bytes_handles_an_out_of_bounds_range_without_raising(self):
        self.write("a.bin", b"0123456789")
        result = self.fm.read_bytes(self.directory, "a.bin", start=100, end=200)
        self.assertEqual(result["status"], "ok")
        self.assertFalse(result["value"]["range_satisfiable"])
        self.assertEqual(result["value"]["data"], b"")

    def test_read_text_reads_a_small_file(self):
        self.write("a.txt", "hello".encode("utf-8"))
        result = self.fm.read_text(self.directory, "a.txt")
        self.assertEqual(result["value"], {"text": "hello", "truncated": False})

    def test_read_text_truncates_over_max_bytes(self):
        self.write("a.txt", b"0123456789")
        result = self.fm.read_text(self.directory, "a.txt", max_bytes=4)
        self.assertEqual(result["value"]["text"], "0123")
        self.assertTrue(result["value"]["truncated"])

    def test_read_json_parses_valid_json(self):
        self.write("a.json", b'{"a": 1}')
        result = self.fm.read_json(self.directory, "a.json")
        self.assertEqual(result, {"status": "ok", "value": {"a": 1}})

    def test_read_json_reports_a_clear_error_on_invalid_json(self):
        self.write("a.json", b"{not json")
        result = self.fm.read_json(self.directory, "a.json")
        self.assertEqual(result["status"], "error")
        self.assertIn("valid JSON", result["message"])


class Writing(WithTempDirectory):

    def test_create_folder_is_recursive_and_idempotent(self):
        self.assertEqual(self.fm.create_folder(self.directory, "a/b/c")["status"], "ok")
        self.assertTrue(os.path.isdir(self.path("a/b/c")))
        self.assertEqual(self.fm.create_folder(self.directory, "a/b/c")["status"], "ok")

    def test_create_folder_reports_conflict_for_an_existing_file(self):
        self.write("taken")
        self.assertEqual(self.fm.create_folder(self.directory, "taken")["status"], "conflict")

    def test_write_file_content_matches_on_disk(self):
        self.assertEqual(self.fm.write_file(self.directory, "a.txt", b"hello")["status"], "ok")
        with open(self.path("a.txt"), "rb") as file:
            self.assertEqual(file.read(), b"hello")

    def test_write_file_without_overwrite_leaves_the_original_untouched(self):
        self.write("a.txt", b"original")
        result = self.fm.write_file(self.directory, "a.txt", b"new")
        self.assertEqual(result["status"], "conflict")
        with open(self.path("a.txt"), "rb") as file:
            self.assertEqual(file.read(), b"original")

    def test_write_file_with_overwrite_replaces_the_content(self):
        self.write("a.txt", b"original")
        result = self.fm.write_file(self.directory, "a.txt", b"new", overwrite=True)
        self.assertEqual(result["status"], "ok")
        with open(self.path("a.txt"), "rb") as file:
            self.assertEqual(file.read(), b"new")

    def test_write_file_reports_missing_when_the_parent_folder_does_not_exist(self):
        result = self.fm.write_file(self.directory, "nope/a.txt", b"x")
        self.assertEqual(result["status"], "missing")

    def test_write_file_denies_and_writes_nothing_on_a_read_only_directory(self):
        directory = Directory(path=self.tmp, access="read")
        result = self.fm.write_file(directory, "a.txt", b"x")
        self.assertEqual(result["status"], "denied")
        self.assertFalse(os.path.exists(self.path("a.txt")))

    def test_write_file_leaves_no_temp_file_after_success(self):
        self.fm.write_file(self.directory, "a.txt", b"x")
        leftovers = [name for name in os.listdir(self.tmp) if name.startswith(".scope-tmp-")]
        self.assertEqual(leftovers, [])

    def test_write_file_leaves_no_temp_file_after_a_failed_write(self):
        with mock.patch("file_manager.writing.os.replace", side_effect=OSError("disk full")):
            result = self.fm.write_file(self.directory, "a.txt", b"x")
        self.assertEqual(result["status"], "error")
        leftovers = [name for name in os.listdir(self.tmp) if name.startswith(".scope-tmp-")]
        self.assertEqual(leftovers, [])

    def test_write_file_writes_its_temp_file_in_the_same_folder_as_the_target(self):
        os.makedirs(self.path("sub"))
        real_mkstemp = tempfile.mkstemp
        seen = {}

        def spy(*args, **kwargs):
            seen["dir"] = kwargs.get("dir")
            return real_mkstemp(*args, **kwargs)

        with mock.patch("file_manager.writing.tempfile.mkstemp", side_effect=spy):
            self.fm.write_file(self.directory, "sub/a.txt", b"x")

        self.assertEqual(seen["dir"], self.path("sub"))

    def test_write_json_round_trips_through_read_json(self):
        self.fm.write_json(self.directory, "a.json", {"x": [1, 2, 3]})
        result = self.fm.read_json(self.directory, "a.json")
        self.assertEqual(result["value"], {"x": [1, 2, 3]})

    def test_rename_moves_within_the_same_folder(self):
        self.write("a.txt", b"hi")
        self.assertEqual(self.fm.rename(self.directory, "a.txt", "b.txt")["status"], "ok")
        self.assertFalse(os.path.exists(self.path("a.txt")))
        self.assertTrue(os.path.exists(self.path("b.txt")))

    def test_rename_reports_conflict_on_a_name_collision(self):
        self.write("a.txt")
        self.write("b.txt")
        self.assertEqual(self.fm.rename(self.directory, "a.txt", "b.txt")["status"], "conflict")

    def test_move_moves_a_file_across_subfolders(self):
        self.write("from/a.txt", b"hi")
        os.makedirs(self.path("to"))
        result = self.fm.move(self.directory, "from/a.txt", "to/a.txt")
        self.assertEqual(result["status"], "ok")
        self.assertFalse(os.path.exists(self.path("from/a.txt")))
        self.assertTrue(os.path.exists(self.path("to/a.txt")))

    def test_move_reports_conflict_without_overwrite(self):
        self.write("a.txt")
        self.write("b.txt")
        self.assertEqual(self.fm.move(self.directory, "a.txt", "b.txt")["status"], "conflict")

    def test_move_falls_back_to_copy_and_remove_across_filesystems(self):
        self.write("a.txt", b"hi")
        cross_device_error = OSError("cross-device link")
        cross_device_error.errno = errno.EXDEV
        with mock.patch("file_manager.writing.os.replace", side_effect=cross_device_error):
            result = self.fm.move(self.directory, "a.txt", "b.txt")
        self.assertEqual(result["status"], "ok")
        self.assertFalse(os.path.exists(self.path("a.txt")))
        with open(self.path("b.txt"), "rb") as file:
            self.assertEqual(file.read(), b"hi")

    def test_copy_copies_a_folder_recursively(self):
        self.write("from/sub/a.txt", b"hi")
        result = self.fm.copy(self.directory, "from", "to")
        self.assertEqual(result["status"], "ok")
        self.assertTrue(os.path.exists(self.path("from/sub/a.txt")))
        with open(self.path("to/sub/a.txt"), "rb") as file:
            self.assertEqual(file.read(), b"hi")


class Remove(WithTempDirectory):

    def test_removing_something_that_does_not_exist_is_missing(self):
        self.assertEqual(self.fm.remove(self.directory, "nope.txt")["status"], "missing")

    def test_removing_is_denied_with_no_program_run_on_a_read_only_directory(self):
        self.write("a.txt")
        directory = Directory(path=self.tmp, access="read")
        with mock.patch("file_manager.trash.run") as run:
            result = self.fm.remove(directory, "a.txt")
        self.assertEqual(result["status"], "denied")
        run.assert_not_called()

    def test_remove_on_macos_calls_osascript_with_the_path(self):
        self.write("a.txt")
        with mock.patch("platform.system", return_value="Darwin"), \
                mock.patch("file_manager.trash.run", return_value=CommandResult(ok=True)) as run:
            result = self.fm.remove(self.directory, "a.txt")
        self.assertEqual(result["status"], "ok")
        args = run.call_args[0][0]
        self.assertEqual(args[0], "osascript")
        self.assertIn(os.path.realpath(self.path("a.txt")), args[2])

    def test_remove_on_windows_asks_for_the_recycle_bin(self):
        self.write("a.txt")
        with mock.patch("platform.system", return_value="Windows"), \
                mock.patch("file_manager.trash.run", return_value=CommandResult(ok=True)) as run:
            result = self.fm.remove(self.directory, "a.txt")
        self.assertEqual(result["status"], "ok")
        args = run.call_args[0][0]
        self.assertEqual(args[0], "powershell")
        self.assertIn("SendToRecycleBin", args[-1])
        self.assertIn("DeleteFile", args[-1])

    def test_remove_on_windows_uses_delete_directory_for_a_folder(self):
        os.makedirs(self.path("afolder"))
        with mock.patch("platform.system", return_value="Windows"), \
                mock.patch("file_manager.trash.run", return_value=CommandResult(ok=True)) as run:
            self.fm.remove(self.directory, "afolder")
        self.assertIn("DeleteDirectory", run.call_args[0][0][-1])

    def test_remove_on_linux_tries_gio_first(self):
        self.write("a.txt")
        with mock.patch("platform.system", return_value="Linux"), \
                mock.patch("file_manager.trash.run", return_value=CommandResult(ok=True)) as run:
            result = self.fm.remove(self.directory, "a.txt")
        self.assertEqual(result["status"], "ok")
        self.assertEqual(run.call_args[0][0][0], "gio")

    def test_remove_on_linux_falls_back_when_gio_is_not_found(self):
        self.write("a.txt")
        with mock.patch("platform.system", return_value="Linux"), \
                mock.patch("file_manager.trash.run", return_value=not_found()), \
                mock.patch("file_manager.trash._freedesktop_trash", return_value=True) as fallback:
            result = self.fm.remove(self.directory, "a.txt")
        self.assertEqual(result["status"], "ok")
        fallback.assert_called_once()

    def test_remove_on_linux_errors_rather_than_deleting_when_nothing_can_trash_it(self):
        self.write("a.txt")
        with mock.patch("platform.system", return_value="Linux"), \
                mock.patch("file_manager.trash.run", return_value=not_found()), \
                mock.patch("file_manager.trash._freedesktop_trash", return_value=False):
            result = self.fm.remove(self.directory, "a.txt")
        self.assertEqual(result["status"], "error")
        self.assertTrue(os.path.exists(self.path("a.txt")))

    def test_freedesktop_trash_moves_the_file_into_the_trash_spec_layout(self):
        with tempfile.TemporaryDirectory() as home:
            home_trash = os.path.join(home, ".local", "share", "Trash")
            target = self.path("doomed.txt")
            with open(target, "w") as file:
                file.write("bye")

            real_expanduser = os.path.expanduser

            def fake_expanduser(value):
                return home_trash if value == "~/.local/share/Trash" else real_expanduser(value)

            with mock.patch("file_manager.trash.os.path.expanduser", side_effect=fake_expanduser):
                self.assertTrue(file_manager.trash._freedesktop_trash(target))

            self.assertFalse(os.path.exists(target))
            self.assertTrue(os.path.exists(os.path.join(home_trash, "files", "doomed.txt")))
            self.assertTrue(os.path.exists(os.path.join(home_trash, "info", "doomed.txt.trashinfo")))


class Reveal(WithTempDirectory):

    def test_reveal_on_macos_uses_open_dash_r(self):
        self.write("a.txt")
        with mock.patch("platform.system", return_value="Darwin"), \
                mock.patch("file_manager.desktop.run", return_value=CommandResult(ok=True)) as run:
            result = self.fm.reveal(self.directory, "a.txt")
        self.assertEqual(result["status"], "ok")
        self.assertEqual(run.call_args[0][0][:2], ["open", "-R"])

    def test_reveal_on_windows_treats_a_non_zero_exit_as_success(self):
        self.write("a.txt")
        with mock.patch("platform.system", return_value="Windows"), \
                mock.patch("file_manager.desktop.run", return_value=CommandResult(ok=False, error="exit code 1")) as run:
            result = self.fm.reveal(self.directory, "a.txt")
        self.assertEqual(result["status"], "ok")
        self.assertTrue(run.call_args[0][0][1].startswith("/select,"))

    def test_reveal_on_windows_reports_a_real_error_when_explorer_is_missing(self):
        self.write("a.txt")
        with mock.patch("platform.system", return_value="Windows"), \
                mock.patch("file_manager.desktop.run", return_value=not_found()):
            result = self.fm.reveal(self.directory, "a.txt")
        self.assertEqual(result["status"], "error")

    def test_reveal_on_linux_opens_the_parent_folder(self):
        self.write("a.txt")
        with mock.patch("platform.system", return_value="Linux"), \
                mock.patch("file_manager.desktop.run", return_value=CommandResult(ok=True)) as run:
            result = self.fm.reveal(self.directory, "a.txt")
        self.assertEqual(result["status"], "ok")
        self.assertEqual(run.call_args[0][0], ["xdg-open", self.tmp])


class PickFolder(unittest.TestCase):

    def setUp(self):
        self.fm = FileManager()

    def test_pick_folder_on_macos_returns_the_chosen_path(self):
        with mock.patch("platform.system", return_value="Darwin"), \
                mock.patch("file_manager.desktop.run", return_value=CommandResult(ok=True, stdout="/Users/me/data\n")):
            result = self.fm.pick_folder()
        self.assertEqual(result, {"status": "ok", "value": "/Users/me/data"})

    def test_pick_folder_on_macos_cancel_is_ok_with_no_value(self):
        with mock.patch("platform.system", return_value="Darwin"), \
                mock.patch("file_manager.desktop.run", return_value=CommandResult(ok=False, error="exit code 1", stderr="(-128)")):
            result = self.fm.pick_folder()
        self.assertEqual(result, {"status": "ok", "value": None})

    def test_pick_folder_on_windows_empty_output_is_a_cancel(self):
        with mock.patch("platform.system", return_value="Windows"), \
                mock.patch("file_manager.desktop.run", return_value=CommandResult(ok=True, stdout="")):
            result = self.fm.pick_folder()
        self.assertEqual(result, {"status": "ok", "value": None})

    def test_pick_folder_on_linux_falls_back_to_kdialog_when_zenity_is_missing(self):
        with mock.patch("platform.system", return_value="Linux"), \
                mock.patch("file_manager.desktop.run", side_effect=[not_found(), CommandResult(ok=True, stdout="/home/me/data\n")]) as run:
            result = self.fm.pick_folder()
        self.assertEqual(result, {"status": "ok", "value": "/home/me/data"})
        self.assertEqual(run.call_args_list[0][0][0][0], "zenity")
        self.assertEqual(run.call_args_list[1][0][0][0], "kdialog")

    def test_pick_folder_on_linux_is_missing_when_neither_program_exists(self):
        with mock.patch("platform.system", return_value="Linux"), \
                mock.patch("file_manager.desktop.run", return_value=not_found()):
            result = self.fm.pick_folder()
        self.assertEqual(result["status"], "missing")


class PickFile(unittest.TestCase):

    def setUp(self):
        self.fm = FileManager()

    def pick(self, system, *results):
        with mock.patch("platform.system", return_value=system), \
                mock.patch("file_manager.desktop.run", side_effect=results) as run:
            return self.fm.pick_file(title="Choose"), [call[0][0] for call in run.call_args_list]

    def test_pick_file_on_macos_returns_the_chosen_path(self):
        result, commands = self.pick("Darwin", CommandResult(ok=True, stdout="/Users/me/best.pt\n"))
        self.assertEqual(result, {"status": "ok", "value": "/Users/me/best.pt"})
        self.assertIn("choose file", commands[0][2])

    def test_pick_file_on_macos_cancel_is_ok_with_no_value(self):
        result, _ = self.pick("Darwin", CommandResult(ok=False, error="exit code 1", stderr="(-128)"))
        self.assertEqual(result, {"status": "ok", "value": None})

    def test_pick_file_on_windows_empty_output_is_a_cancel(self):
        result, commands = self.pick("Windows", CommandResult(ok=True, stdout=""))
        self.assertEqual(result, {"status": "ok", "value": None})
        self.assertIn("OpenFileDialog", commands[0][-1])

    def test_pick_file_on_linux_falls_back_to_kdialog(self):
        result, commands = self.pick("Linux", not_found(), CommandResult(ok=True, stdout="/home/me/best.pt\n"))
        self.assertEqual(result, {"status": "ok", "value": "/home/me/best.pt"})
        self.assertEqual([command[0] for command in commands], ["zenity", "kdialog"])


class TrashModelFolder(unittest.TestCase):
    """The Node server's entry point for removing a model. The Trash itself is mocked."""

    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.models = os.path.realpath(temporary.name)
        os.mkdir(os.path.join(self.models, "mine"))

    def trash(self, model_id):
        with mock.patch("platform.system", return_value="Darwin"), \
                mock.patch("file_manager.trash.run", return_value=CommandResult(ok=True)) as run:
            return model_files.trash(self.models, model_id), run

    def test_a_model_folder_goes_to_the_trash(self):
        result, run = self.trash("mine")
        self.assertEqual(result["status"], "ok")
        self.assertIn(os.path.join(self.models, "mine"), run.call_args[0][0][2])

    def test_ids_that_are_not_a_folder_name_are_refused(self):
        for bad in ("..", ".", "", "a/b", "../mine", ".hidden", "MINE"):
            result, run = self.trash(bad)
            self.assertNotEqual(result["status"], "ok", bad)
            run.assert_not_called()

    def test_a_link_or_a_file_is_refused(self):
        os.symlink(os.path.join(self.models, "mine"), os.path.join(self.models, "linked"))
        with open(os.path.join(self.models, "plain"), "w") as file:
            file.write("x")
        for name in ("linked", "plain"):
            result, run = self.trash(name)
            self.assertEqual(result["status"], "denied", name)
            run.assert_not_called()


class PickForProject(WithTempDirectory):
    """The server's `pick` and `destination` operations. The picker itself is mocked."""

    def run_pick(self, operation, start, picked):
        reply = {"status": "ok", "value": picked}
        with mock.patch.object(project_images.files, "pick_folder", return_value=reply) as pick_folder:
            return project_images.run(operation, start, "read", ""), pick_folder.call_args[1]["initial_path"]

    def test_starts_at_an_existing_folder_and_drops_the_trailing_slash(self):
        result, start = self.run_pick("pick", self.tmp, self.tmp + "/")
        self.assertEqual(result, {"status": "ok", "value": self.tmp})
        self.assertEqual(start, self.tmp)

    def test_a_starting_folder_that_is_not_there_is_left_out(self):
        for start in ("", os.path.join(self.tmp, "gone")):
            self.assertIsNone(self.run_pick("destination", start, self.tmp)[1])

    def test_a_cancelled_picker_gives_no_value(self):
        for operation in ("pick", "destination"):
            self.assertEqual(self.run_pick(operation, "", None)[0], {"status": "ok", "value": None})

    def test_a_save_destination_is_a_real_path(self):
        link = os.path.join(self.tmp, "link")
        os.mkdir(os.path.join(self.tmp, "real"))
        os.symlink(os.path.join(self.tmp, "real"), link)
        self.assertEqual(self.run_pick("destination", "", link)[0]["value"], os.path.join(self.tmp, "real"))


class ListProjectImages(WithTempDirectory):

    def test_filters_by_check_status_and_filename_query(self):
        self.write("afternoon/tea_022.jpg", b"a")
        self.write("afternoon/tea_026.jpg", b"b")
        self.write("morning/tea_019.jpg", b"c")
        initial = project_images.run("list", os.path.realpath(self.tmp), "read", "0", listing={"recursive": True})
        self.assertEqual(initial["status"], "ok")
        by_name = {item["name"]: item["revision"] for item in initial["value"]["images"]}
        reviews = [
            {"name": "afternoon/tea_022.jpg", "revision": by_name["afternoon/tea_022.jpg"], "empty": False},
            {"name": "afternoon/tea_026.jpg", "revision": "stale:rev", "empty": False},
        ]

        checked = project_images.run(
            "list", os.path.realpath(self.tmp), "read", "0",
            listing={"recursive": True, "reviews": reviews, "filter": "check"},
        )
        self.assertEqual(checked["status"], "ok")
        self.assertEqual([i["name"] for i in checked["value"]["images"]], ["afternoon/tea_026.jpg"])
        self.assertEqual(checked["value"]["total"], 3)
        self.assertEqual(checked["value"]["reviewed"], 1)
        self.assertEqual(checked["value"]["needsCheck"], 1)
        self.assertEqual(checked["value"]["matching"], 1)

        searched = project_images.run(
            "list", os.path.realpath(self.tmp), "read", "0",
            listing={"recursive": True, "reviews": reviews, "filter": "all", "query": "MORNING"},
        )
        self.assertEqual(searched["status"], "ok")
        self.assertEqual([i["name"] for i in searched["value"]["images"]], ["morning/tea_019.jpg"])
        self.assertEqual(searched["value"]["images"][0]["index"], 2)
        self.assertEqual(searched["value"]["matching"], 1)


class Structure(unittest.TestCase):

    def test_no_method_is_defined_in_two_mixins(self):
        # Two copies means the one earlier in the MRO silently wins and the other is dead code.
        seen: dict[str, str] = {}
        for cls in FileManager.__mro__[1:]:
            if cls is object:
                continue
            for name in vars(cls):
                if name.startswith("__"):
                    continue
                self.assertNotIn(name, seen, f"{name} is defined in both {seen.get(name)} and {cls.__name__}")
                seen[name] = cls.__name__

    def test_the_public_names_are_importable(self):
        import file_manager

        for name in file_manager.__all__:
            self.assertTrue(hasattr(file_manager, name), name)


if __name__ == "__main__":
    unittest.main()
