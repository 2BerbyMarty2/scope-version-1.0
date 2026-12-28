# Wildlife camera traps

**Who and why.** A conservation researcher returns with 50,000 images, mostly empty frames triggered by wind.

**Done when.** Empty frames filtered out and a species count in a spreadsheet.

## Flow

| Step | What the user does | Tool in S.C.O.P.E. | Status |
| --- | --- | --- | --- |
| 1 | Create a project and describe the goal | Projects: name it "Forest camera survey" | Available |
| 2 | Add the folder of photos as "Read from" | Directories, image browser (PNG, JPEG, WebP; top level of the folder only) | Available |
| 3 | Import images from nested camera and date folders | Recursive folder import | Not planned |
| 4 | Run a pretrained detector to separate empty frames | Batch inference ([plan 04](../plans/04-models.md) covers one image; batch is new) | Not planned |
| 5 | Label species on a small sample | Annotation: classes and boxes | Prototype |
| 6 | Export a training and validation split | Dataset export ([plan 05](../plans/05-datasets.md)) | Available |
| 7 | Train and record the run | Training tab ([plan 06](../plans/06-training.md)) | Prototype |
| 8 | Auto-label new photos, then accept or correct | Model suggestions ([plan 04](../plans/04-models.md)) | Prototype |
| 9 | Review uncertain results with the keyboard only | Review queue and shortcuts ([ideas](../IDEAS.md)) | Idea |
| 10 | Export species counts by camera and date | CSV export | Not planned |

## Main gaps

- Recursive import that copes with tens of thousands of images
- Batch inference
- Review queue
- CSV export

[All user flows](README.md)
