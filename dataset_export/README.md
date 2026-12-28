# dataset_export

Writes a project's reviewed images and boxes as a YOLO detection dataset. The project's Overview page uses it through [DatasetExport.ts](../server/src/DatasetExport.ts), which reads the labels from the database, only passes on folders the user confirmed, and records the finished export so Overview can list it.

`python -m dataset_export check|export` runs from the repo root. It takes JSON on stdin and prints one JSON result in the same form as [file_manager](../file_manager/README.md). Progress goes to stderr as JSON lines. It needs Pillow, and OpenCV when a recipe is used.

## What it writes

```text
<project>-v1/
  data.yaml          class names and split folders, for Ultralytics
  manifest.json      where every image came from, the split, seed, recipe version and counts
  images/train|val|test/
  labels/train|val|test/
```

## Rules

- **Only good images.** Every image is read in full and compared with the content that was labeled before anything is written. Missing, changed or unreadable images stop the export unless the user chose to leave them out.
- **Reviewed images only.** An image confirmed as empty gets an empty label file.
- **All or nothing.** Files go to a hidden `.scope-export-…` folder, are read back and checked, and only then renamed to the next free version. A failure or cancel removes the hidden folder. Earlier versions are never touched.
- **The split repeats.** The same images, percentages and seed give the same split. Identical images always share a split. Numbered frames share one when asked.
- **Originals are copied as they are.** A photo with an orientation tag is saved upright as PNG instead, because the boxes belong to the upright image and not every tool reads the tag. With a recipe, every image is saved as PNG and its boxes are moved by [labels.py](../vision/labels.py).
- **No full paths.** The manifest names folders, not where they are on the computer.

## Known gaps

- Copied originals keep their metadata, which can include where a photo was taken. Check before sharing a dataset.
- If the program is killed outright (or cancelled on Windows), the hidden folder can stay behind. It is safe to delete.
- Only checked on macOS.

Run the tests with `.venv/bin/python -m unittest discover -s dataset_export/tests -t .`.
