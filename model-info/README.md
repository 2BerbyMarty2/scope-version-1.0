# model-info: the catalog

One JSON file per model that **can be downloaded**, named after the model's `id`. These are the standard models in the app's Models list. The app reads every `*.json` file in this folder and validates it against `modelInfoSchema` in `shared/src/types.ts`. A file that doesn't match is skipped and reported in the browser console, so a typo can't break the app.

## Onboarded is not downloaded

A model is **onboarded** when it has its own folder in the repo's `models/` directory, named after its `id`. It still has to be **downloaded**: it only counts as downloaded once that folder holds a weights file (`.pt`, `.pth`, `.onnx`, `.safetensors`, `.ckpt` or `.weights`). Until then the app shows it as available to download.

```
models/
  leaf-detection-v1/
    model.json                              only needed if the model isn't in this catalog
    YOLO-v11-nano-LeafDetection-v1.pt       its weights
```

- Creating `models/yolo11s/` onboards the catalog model `yolo11s` (its details then show the folder). Adding `weights.pt` to that folder makes it downloaded; deleting the folder puts it back to available to download.
- A folder may hold its own `model.json` (same format as the files here). That is how a model that isn't in the catalog, like your own fine-tuned one, describes itself. If a catalog model's folder also has a `model.json`, the folder's copy wins.
- The folder name must equal the `id` inside its `model.json`, otherwise the folder is skipped and reported.

## What is in a file

Required: `schemaVersion`, `order`, `id`, `name`, `type`, `description`, `size`, `support` and `details` (summary, architecture, parameters, input size, format, classes, license, source, and the main `metric`). Every file in this folder is a **standard** model (`kind` is left out; it defaults to `"standard"`). Models you train yourself are described in their own folder instead (see below).

Optional, and they fill in the model's own page (every catalog model has all of them):

| Field | What it holds |
|---|---|
| `family` | The family it belongs to (`ResNet`, `YOLO11`, …). Models of the same family and type are listed together on the page. |
| `about` | `overview` (paragraphs), `bestFor`, `strengths`, `limitations`. |
| `origin` | `year`, `authors`, `trainedOn`, and the `paper` (title + link). For a trained model also `trainedAt` (when) and `previousVersion` (the id of the version it replaces). |
| `benchmarks` | More figures than the main `metric`: top-5 accuracy, GFLOPS, CPU and GPU speed. |
| `figuresFrom` | Where the figures come from, shown under Performance. |
| `licenseNote` | Extra licence wording, quoted from the source. |
| `links` | Documentation, source code, weights, training recipe. |

## Where the data comes from

Researched in September 2026 and checked against the primary sources:

- **Ultralytics YOLO11** (detection, segmentation, classification): the Ultralytics YOLO11 documentation for accuracy, parameters, FLOPs and speeds, and the `ultralytics/assets` v8.3.0 release for file sizes.
- **torchvision**: the torchvision model documentation and source (`_file_size`, `_docs`) for accuracy, parameters, GFLOPS, file size and notes on each implementation.
- **Papers**: the title, authors and first-submission date of each paper, from arXiv (and the NeurIPS page for AlexNet).
- The wording of `overview`, `strengths`, `limitations` and `bestFor` is an editorial summary built on those figures and on well-known properties of each design. It is worth a read before you rely on it.
- Every link was checked to load when the data was written.
- **Sizes** are shown in MB with one decimal, as reported by the sources (binary MB, so a file that Finder shows as 5.6 MB is 5.3 MB here). Your own model's size uses the same convention.
- Ultralytics has since released **YOLO26** (January 2026). It is not in this catalog yet; the YOLO11 pages mention it.

## Does the current software support it?

Each file has a `support` block:

```json
"support": {
  "status": "unsupported",
  "reason": "Segmentation isn't supported yet — only object detection has a pipeline for now."
}
```

| `status` | Meaning |
|---|---|
| `supported` | This version of S.C.O.P.E. can work with the model. |
| `partial` | It can work with the model for some things but not others; say which in `reason`. |
| `unsupported` | It can't yet. |

`reason` is required. It is the hover text on the badge and is shown under Software support on the model's page. When a feature ships (for example segmentation), change `status` and `reason` in the files for that model type.

## Standard and trained models

Every model has a `kind`:

| `kind` | Meaning |
|---|---|
| `standard` | A pre-trained model from a source like Ultralytics or torchvision. This is the default and the kind of every file in this folder. |
| `trained` | A model you trained yourself, usually by fine-tuning a standard one. The list shows these first, under "Trained by you", with a **Trained** badge. |

A trained model lives in its own folder, `models/<id>/model.json` (it isn't in this catalog), and looks like this:

```json
{
  "kind": "trained",
  "basedOn": "yolo11n",
  "origin": { "year": 2026, "authors": "You", "trainedOn": "Your own leaf images", "trainedAt": "2026-03-30", "previousVersion": "leaf-detection-v1" }
}
```

(plus the usual required fields). `basedOn` is the id of the model it was trained from; its page links to that model, and the base model's page lists it under "Trained from this". `previousVersion` is optional and links to the version this one replaces.

**Support is inherited.** Leave out `support` on a trained model and it takes the status and reason of its `basedOn` model ("Inherited from YOLO11n: …"), so it stays correct when you switch the base model on or off. Give it a `support` block of its own to override that. A trained model needs one or the other: with neither `support` nor a `basedOn` that exists, it is skipped and reported in the console.

## Turning on support, one model at a time

Every file has its own `support` block, so you can switch models on one by one as you build the pipeline for them: set `status` to `supported` (or `partial`) in that model's file and change the `reason`. Nothing else needs to change. Today only the YOLO object-detection models are `supported`; your fine-tuned model inherits that from the YOLO11n it was trained from.

## Where the models come from

- **Ultralytics YOLO11**: detection, segmentation and classification, five sizes each (`.pt`).
- **torchvision (PyTorch)**: classification (AlexNet, ResNet-18/34/50/101/152, VGG-16, MobileNetV3-Large, EfficientNet-B0, DenseNet-121, ConvNeXt-Tiny, ViT-B/16), object detection (Faster R-CNN, RetinaNet, SSD300, SSDlite320, FCOS) and segmentation (Mask R-CNN, DeepLabV3, FCN, LRASPP). Their accuracy, parameter counts and file sizes were checked against torchvision's published tables and source. Different frameworks need different runtimes, which is why these are `unsupported` for now.

## Adding a model

To make a model available to download, copy an existing file, change the `id` (it must be unique and match the file name), the `name` and the details, and set `order` (lower numbers come first in the list).

## What is not stored here

- **Whether a model is onboarded or downloaded**: that comes from the folder and the weights file in `models/`, so it can't go stale in a file. ("Downloading" is placeholder until a server can run downloads.)
- **Which projects use a model**: that is stored on the project.

## Download sources

`download` (`url`, `bytes`, `sha256`) makes the Download button work. The URL must be an Ultralytics assets release `.pt`. Record the size and checksum from a file you fetched and trust; entries without the block stay disabled.
