# Construction site safety

**Who and why.** A safety officer checks site footage for missing helmets and vests. Lighting and camera angles differ at every site.

**Done when.** Flagged moments for review, with faces protected, and known performance for each site.

## Flow

| Step | What the user does | Tool in S.C.O.P.E. | Status |
| --- | --- | --- | --- |
| 1 | Create a project and describe the goal | Projects: name it "PPE check" | Available |
| 2 | Extract frames from each site's footage into one folder per site | Video frame extraction | Not planned |
| 3 | Add the site folders as "Read from" | Directories | Available |
| 4 | Blur faces before labeling or sharing | Face blurring | Not planned |
| 5 | Label person, helmet and vest | Annotation: classes and boxes | Prototype |
| 6 | Export a training and validation split | Dataset export ([plan 05](../plans/05-datasets.md)) | Available |
| 7 | Train and record the run | Training tab ([plan 06](../plans/06-training.md)) | Prototype |
| 8 | Mark the zones where equipment is required | Zones of interest | Not planned |
| 9 | Run on new footage | Video inference (extension in [plan 04](../plans/04-models.md)) | Planned |
| 10 | Compare runs on the same held-out images | History ([plan 06](../plans/06-training.md)) and the dashboard ([plan 07](../plans/07-graph-dashboard.md)) | Prototype |

## Main gaps

- Video input
- Face blurring
- Zones of interest
- Results grouped by site

[All user flows](README.md)
