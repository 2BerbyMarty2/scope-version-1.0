# Factory defect inspection

**Who and why.** A quality lead at a small manufacturer wants to catch cracks and missing pieces on parts. Photos must stay on site. Defects are rare: thousands of good parts, a few dozen bad ones.

**Done when.** A model that marks each defect and gives a pass or fail, running on the line computer.

## Flow

| Step | What the user does | Tool in S.C.O.P.E. | Status |
| --- | --- | --- | --- |
| 1 | Create a project and describe the goal | Projects: name it "Bottle cap inspection" | Available |
| 2 | Add the folder of photos as "Read from" | Directories, image browser (PNG, JPEG, WebP; top level of the folder only) | Available |
| 3 | Pick a small detection or segmentation model | Model library | Available |
| 4 | Define defect classes (crack, chip, missing piece) | Annotation: classes | Prototype |
| 5 | Box each defect and confirm good parts as empty | Annotation: boxes and empty reviews | Prototype |
| 6 | Outline irregular defects precisely | Polygon labeling (optional extension in [plan 02](../plans/02-annotation.md)) | Planned |
| 7 | Export a training and validation split | Dataset export ([plan 05](../plans/05-datasets.md)) | Available |
| 8 | Train and record the run | Training tab ([plan 06](../plans/06-training.md)) | Prototype |
| 9 | Set the pass/fail confidence threshold | Confidence filter ([plan 04](../plans/04-models.md)); saved pass/fail rule is new | Not planned |
| 10 | Test on the line camera | Live camera (extension in [plan 04](../plans/04-models.md)) | Planned |
| 11 | Export the model to the line computer | ONNX export | Not planned |

## Main gaps

- Balanced splits and per-class results for rare defects
- A saved pass/fail threshold
- ONNX export

[All user flows](README.md)
