import json
import os
import stat
import tempfile
import unittest
import zipfile

from PIL import Image

from file_manager import dataset_files, dataset_import, portable_archive, yolo_labels


class DatasetImportTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = os.path.realpath(temporary.name)
        self.source = os.path.join(root, "Leaves")
        self.workspace = os.path.join(root, "workspace")
        self.staging = os.path.join(self.workspace, "staging", "job")
        os.makedirs(os.path.join(self.workspace, "staging"))
        for name in ("train/a.png", "val/a.png", "data.yaml", ".secret"):
            self.write(name, name)

    def write(self, name, text):
        path = os.path.join(self.source, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w") as file:
            file.write(text)

    def copy(self, **options):
        return dataset_import.copy(self.source, self.workspace, self.staging, **options)

    def test_scan_counts_and_excludes(self):
        os.symlink("/etc/hosts", os.path.join(self.source, "outside.png"))
        value = dataset_import.scan(self.source, self.workspace)["value"]
        self.assertEqual((value["images"], value["otherFiles"], value["folders"], value["excluded"]), (2, 1, 2, 2))

    def test_copy_keeps_nested_names_and_leaves_the_source(self):
        before = sorted(os.walk(self.source))
        value = self.copy()["value"]
        self.assertEqual((value["files"], value["images"]), (3, 2))
        for name in ("train/a.png", "val/a.png"):
            with open(os.path.join(self.staging, "files", name)) as file:
                self.assertEqual(file.read(), name)
        with open(os.path.join(self.staging, "index.json")) as file:
            self.assertEqual([entry["path"] for entry in json.load(file)], ["data.yaml", "train/a.png", "val/a.png"])
        self.assertEqual(sorted(os.walk(self.source)), before)

    def test_links_are_not_copied(self):
        os.symlink("/etc", os.path.join(self.source, "linked"))
        self.assertEqual(self.copy()["value"]["files"], 3)
        self.assertFalse(os.path.lexists(os.path.join(self.staging, "files", "linked")))

    def test_the_workspace_cannot_be_imported(self):
        for source in (self.workspace, os.path.dirname(self.workspace)):
            self.assertEqual(dataset_import.scan(source, self.workspace)["status"], "denied")

    def test_a_copy_outside_the_workspace_is_refused(self):
        result = dataset_import.copy(self.source, self.workspace, self.source + "-copy")
        self.assertEqual(result["status"], "denied")

    def test_a_stopped_copy_leaves_nothing(self):
        def stop(done, total):
            raise dataset_import.Stopped()
        with self.assertRaises(dataset_import.Stopped):
            self.copy(progress=stop)
        self.assertFalse(os.path.exists(self.staging))

    def test_a_changed_source_fails_and_cleans_up(self):
        def change(done, total):
            if done == 1:
                self.write("train/a.png", "changed after the folder was listed")
        self.assertEqual(self.copy(progress=change)["status"], "error")
        self.assertFalse(os.path.exists(self.staging))

    def test_a_folder_without_images_is_refused(self):
        os.remove(os.path.join(self.source, "train/a.png"))
        os.remove(os.path.join(self.source, "val/a.png"))
        self.assertEqual(self.copy()["status"], "error")

    def test_extract_valid_zip_and_rejects_unsafe_entries(self):
        archive = os.path.join(self.workspace, "staging", "good.zip")
        with zipfile.ZipFile(archive, "w") as zf:
            zf.writestr("train/leaf.png", b"img1")
            zf.writestr("val/leaf.png", b"img2")
            zf.writestr("README.txt", b"inert")
        res = dataset_import.extract(archive, self.workspace, self.staging)
        self.assertEqual(res["status"], "ok")
        self.assertEqual((res["value"]["files"], res["value"]["images"]), (3, 2))

        # Traversal
        bad_trav = os.path.join(self.workspace, "staging", "trav.zip")
        with zipfile.ZipFile(bad_trav, "w") as zf:
            zf.writestr("../escape.png", b"x")
        self.assertEqual(dataset_import.extract(bad_trav, self.workspace, self.staging + "-t")["status"], "error")

        # Absolute path
        bad_abs = os.path.join(self.workspace, "staging", "abs.zip")
        with zipfile.ZipFile(bad_abs, "w") as zf:
            zf.writestr("/etc/passwd.png", b"x")
        self.assertEqual(dataset_import.extract(bad_abs, self.workspace, self.staging + "-a")["status"], "error")

        # Symlink entry
        bad_link = os.path.join(self.workspace, "staging", "link.zip")
        with zipfile.ZipFile(bad_link, "w") as zf:
            info = zipfile.ZipInfo("evil.png")
            info.external_attr = (stat.S_IFLNK | 0o777) << 16
            zf.writestr(info, "/etc/hosts")
        self.assertEqual(dataset_import.extract(bad_link, self.workspace, self.staging + "-l")["status"], "error")

        # Case-insensitive duplicate destination
        bad_dup = os.path.join(self.workspace, "staging", "dup.zip")
        with zipfile.ZipFile(bad_dup, "w") as zf:
            zf.writestr("Leaf.png", b"1")
            zf.writestr("leaf.png", b"2")
        self.assertEqual(dataset_import.extract(bad_dup, self.workspace, self.staging + "-d")["status"], "error")

        # Byte limit guard
        self.assertEqual(
            dataset_import.extract(archive, self.workspace, self.staging + "-b", max_bytes=4)["status"],
            "error",
        )

    def test_yolo_label_preview_and_extract(self):
        ds = os.path.join(self.workspace, "yolo-ds")
        os.makedirs(os.path.join(ds, "images", "train"))
        os.makedirs(os.path.join(ds, "labels", "train"))
        Image.new("RGB", (100, 100), (10, 100, 20)).save(os.path.join(ds, "images", "train", "leaf.png"))
        Image.new("RGB", (100, 100), (20, 100, 30)).save(os.path.join(ds, "images", "train", "empty.png"))
        with open(os.path.join(ds, "classes.txt"), "w") as f:
            f.write("Leaf\nSpot\n")
        with open(os.path.join(ds, "labels", "train", "leaf.txt"), "w") as f:
            f.write("0 0.5 0.5 0.4 0.2\n")
        with open(os.path.join(ds, "labels", "train", "empty.txt"), "w") as f:
            f.write("")
        with open(os.path.join(ds, "labels", "train", "orphan.txt"), "w") as f:
            f.write("0 0.5 0.5 0.2 0.2\n")

        rel = [
            "classes.txt",
            "images/train/leaf.png",
            "images/train/empty.png",
            "labels/train/leaf.txt",
            "labels/train/empty.txt",
            "labels/train/orphan.txt",
        ]
        prev = yolo_labels.scan_labels(ds, rel, include_boxes=True)
        self.assertEqual(prev["status"], "ok")
        val = prev["value"]
        self.assertEqual(val["matchedImages"], 2)
        self.assertEqual(val["emptyLabelFiles"], 1)
        self.assertEqual(val["totalBoxes"], 1)
        self.assertEqual(val["unmatchedLabelFiles"], ["labels/train/orphan.txt"])
        self.assertEqual(val["discoveredClasses"][0]["suggestedName"], "Leaf")
        self.assertEqual(len(val["entries"]), 2)

    def test_dataset_files_trash_rejects_bad_ids_and_symlinks(self):
        ds_root = os.path.join(self.workspace, "datasets")
        os.makedirs(ds_root, exist_ok=True)
        os.symlink("/etc", os.path.join(ds_root, "linked-ds"))
        self.assertEqual(dataset_files.trash(ds_root, "../escape")["status"], "denied")
        self.assertEqual(dataset_files.trash(ds_root, "linked-ds")["status"], "denied")
        self.assertEqual(dataset_files.trash(ds_root, "missing-ds")["status"], "missing")

    def test_portable_archive_pack_unpack_and_tamper_detection(self):
        files_root = os.path.join(self.workspace, "p-files")
        os.makedirs(files_root, exist_ok=True)
        img_path = os.path.join(files_root, "leaf.png")
        Image.new("RGB", (20, 20), (10, 120, 40)).save(img_path)
        with open(img_path, "rb") as f:
            raw = f.read()
        import hashlib
        sha = hashlib.sha256(raw).hexdigest()
        manifest = {
            "archiveVersion": 1,
            "exportedAt": "2026-12-29T00:00:00Z",
            "datasets": [{"id": "ds-1", "name": "Leaves"}],
            "files": [{"datasetId": "ds-1", "relPath": "leaf.png", "kind": "image", "size": len(raw), "sha256": sha}],
        }
        out_zip = os.path.join(self.workspace, "staging", "test.scope-project.zip")
        packed = portable_archive.pack(manifest, {"ds-1": files_root}, out_zip)
        self.assertEqual(packed["status"], "ok")

        unpacked = portable_archive.unpack(out_zip, self.workspace, os.path.join(self.workspace, "staging", "u1"))
        self.assertEqual(unpacked["status"], "ok")

        # Tamper with checksum in manifest -> unpack must refuse!
        tampered = os.path.join(self.workspace, "staging", "tampered.zip")
        bad_manifest = {**manifest, "files": [{**manifest["files"][0], "sha256": "0" * 64}]}
        portable_archive.pack(bad_manifest, {"ds-1": files_root}, tampered)
        self.assertEqual(
            portable_archive.unpack(tampered, self.workspace, os.path.join(self.workspace, "staging", "u2"))["status"],
            "error",
        )

    def test_trash_files_rejects_traversal(self):
        from file_manager import dataset_files
        datasets_dir = os.path.join(self.workspace, "datasets")
        files_root = os.path.join(datasets_dir, "ds-safe", "files")
        os.makedirs(files_root, exist_ok=True)
        outside = os.path.join(self.workspace, "outside.txt")
        with open(outside, "w") as f:
            f.write("keep")
        self.assertEqual(dataset_files.trash_files(datasets_dir, "ds-safe", ["../outside.txt"])["status"], "denied")
        self.assertEqual(dataset_files.trash_files(datasets_dir, "ds-safe", ["/etc/passwd"])["status"], "denied")
        self.assertTrue(os.path.exists(outside))


if __name__ == "__main__":
    unittest.main()
