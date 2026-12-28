# Lab or microscopy counting

**Who and why.** A lab technician counts colonies, cells or insect pests on sticky traps. Manual counts are slow and differ between people.

**Done when.** A repeatable count per image that a person can correct, traceable to a model version.

## Flow

| Step | What the user does | Tool in S.C.O.P.E. | Status |
| --- | --- | --- | --- |
| 1 | Create a project and describe the goal | Projects: name it "Sticky trap pest count" | Available |
| 2 | Add the folder of photos as "Read from" | Directories, image browser (PNG, JPEG, WebP; top level of the folder only) | Available |
| 3 | Crop and even out lighting | Preprocessing tab | Prototype |
| 4 | Split large images into tiles so tiny objects stay visible | Tiling | Not planned |
| 5 | Zoom in and box each object | Annotation: boxes (zoom and pan not built yet) | Prototype |
| 6 | Export a training and validation split | Dataset export ([plan 05](../plans/05-datasets.md)) | Available |
| 7 | Train and record the run | Training tab ([plan 06](../plans/06-training.md)) | Planned |
| 8 | Auto-label new photos, then accept or correct | Model suggestions ([plan 04](../plans/04-models.md)) | Planned |
| 9 | Read the count per image and save it | Counting view and export | Not planned |
| 10 | Record which model version produced each result | Run history ([plan 06](../plans/06-training.md)) | Planned |

## Main gaps

- Zoom and pan in the editor
- Tiling
- Counts per image with export
- Model version stored with results

[All user flows](README.md)
