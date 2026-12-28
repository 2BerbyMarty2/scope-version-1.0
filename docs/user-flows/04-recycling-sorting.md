# Recycling sorting

**Who and why.** A recycling centre or student team classifies conveyor items as plastic, metal, glass or paper. Items are dirty, crushed and overlapping, so public datasets perform poorly.

**Done when.** A model fast enough for cheap hardware with known accuracy for each material.

## Flow

| Step | What the user does | Tool in S.C.O.P.E. | Status |
| --- | --- | --- | --- |
| 1 | Create a project and describe the goal | Projects: name it "Conveyor sorting" | Available |
| 2 | Record conveyor video and extract frames | Video frame extraction | Not planned |
| 3 | Add the folder of photos as "Read from" | Directories, image browser (PNG, JPEG, WebP; top level of the folder only) | Available |
| 4 | Label each item by material | Annotation: classes and boxes | Prototype |
| 5 | Add variations in blur, rotation and lighting | Augmentation settings | Not planned |
| 6 | Export a training and validation split | Dataset export ([plan 05](../plans/05-datasets.md)) | Available |
| 7 | Train and record the run | Training tab ([plan 06](../plans/06-training.md)) | Prototype |
| 8 | Check accuracy for each material | Per-class metrics ([plan 06](../plans/06-training.md) covers overall metrics; per-class is new) | Not planned |
| 9 | Check speed on this computer | Device page speed test and compatibility | Available |
| 10 | Check speed on the target board (Jetson, Raspberry Pi) | Target-device benchmark | Not planned |
| 11 | Run on the conveyor video | Video inference (extension in [plan 04](../plans/04-models.md)) | Planned |

## Main gaps

- Video frame extraction
- Augmentation controls
- Per-class metrics
- Benchmarks for hardware other than this computer

[All user flows](README.md)
