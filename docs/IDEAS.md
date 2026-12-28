# Ideas to explore

These are options for future experiments. Move an idea into [plans](plans/README.md) when someone chooses to investigate it.

| Question | Small experiment | Evidence to collect |
| --- | --- | --- |
| Would a review queue speed up labeling? | Filter a sample set to images with no boxes or uncertain classes. | Time required to find missed images and number of false alarms. |
| Would reusable preprocessing settings help? | Apply one named sequence to three images under different lighting. | Preview accuracy and time saved compared with manual setup. |
| Can a project move between machines? | Copy a dataset and remap its root directory once. | Missing references, duplicate filenames and retained labels. |
| Which model fits this device? | Compare two available models on the same images after explicit user initiation. | Median latency, memory usage and quality on the same labeled subset. |
| Would a graph comparison help? | Display two saved runs side by side with their dataset versions. | Whether users can identify which changes explain a result. |
