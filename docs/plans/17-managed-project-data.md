# 17 · Project data and Kaggle browsing

Proposed 2026-12-29. Builds on [folder access and backups](11-directory-workflows-and-backups.md) and [background jobs](12-background-exports-and-formats.md).

## What the user gets

In a project, open **Data → Add data** and choose **Import folder** or **Browse Kaggle**. Both create a local copy owned by that project. Importing from Downloads sends nothing to a cloud service. Once the import finishes, moving, editing or deleting the source has no effect on the copy. Imported data works offline.

For example, import a folder called Leaves, label ten images, then move the original folder off the computer. Reopen Leaves in Annotation and all ten reviews should still be there. A newer Kaggle version appears as a separate import so it cannot silently change training inputs.

## 17.1 · Define a movable workspace

Today [server configuration](../../server/src/config.ts) locates the database separately from the model library. [Image routes](../../server/src/routes/project-images.ts) reopen external folders using remembered permissions. A database backup alone cannot restore the files.

- [x] Treat a workspace as one folder. Default to the existing ignored `data/.scope/` for a normal installation. Keep demo and test roots isolated. Preserve explicit database overrides and derive their managed storage from an isolated workspace, never the normal installation.
- [ ] Keep images as files. Store project ownership, dataset and file IDs, relative paths, sizes, content fingerprints, source details and import status in SQLite. Resolve paths on the server from the selected workspace. Use stable IDs for annotations, default selections and graph references. Keep the original location optional and informational. *(Workspace ID and location built; dataset and file tables come with 17.2.)*
- [x] Give the database and workspace manifest the same workspace ID. Remember the selected root outside the movable folder. When an existing workspace is missing or mismatched, offer **Locate workspace**, **Restore backup** and **Create new workspace**. Never silently seed an empty database over a missing installation.
- [ ] Keep managed files outside static and Vite file serving, including custom roots. Use project-scoped routes with the existing origin checks. Reject requests for another project's files. Keep paths and credentials out of agent replies. *(Static and Vite serving built; project-scoped file routes come with 17.2.)*

Proposed layout, retaining the current run location for compatibility:

```text
<workspace>/
  workspace.json
  projects.sqlite
  projects/<project-id>/
    datasets/<dataset-id>/files/...
    exports/<export-id>/...
    processed/<job-id>/...
  runs/<run-id>/...
  models/<model-id>/...
  staging/<job-id>/...
```

A project owns its copies. Initially, importing the same dataset into two projects uses space twice. Show required space before copying. Defer shared storage until deletion and backup rules are proven.

## 17.2 · Import local folders first

- [ ] Add a **Data** tab and an **Add data** shortcut on Overview. In project creation, defer the copy until the project exists. Make import the default for new input folders. Keep **Link external folder** as an explicit compatibility choice with a warning that the source must stay available.
- [ ] Use the native picker and a temporary read grant. Scan subfolders, preserve relative names and show image counts, other files, estimated size, available disk space and exclusions. Reject links escaping the source, special files, collisions and attempts to import the workspace into itself.
- [ ] Preserve accompanying labels, split folders and metadata. Start with PNG, JPEG and WebP for annotation. List unsupported content before import. Treat accompanying files as inert. Do not execute scripts, load weights or mark images reviewed based on filenames. Offer a separate validated label import with class mapping and preview before applying YOLO detection labels.
- [ ] Copy into staging without moving or modifying originals. Show progress, cancellation and retry across page changes. Persist job state. Verify each copy and detect changed sources. Rename within the same filesystem, then commit the dataset index. Reconcile interrupted jobs on startup, including a crash between rename and commit. Clean up only that job's files.
- [ ] Show each dataset's name, source, version, image count, size, review progress and **Open in Annotation**. Warn on duplicate content and offer to open the existing copy. Distinguish same-named files in different subfolders.

**First delivery check.** Import two nested folders containing the same filename. Save distinct boxes and an empty review. Remove the originals, restart offline and verify thumbnails, reviews, suggestions with a local model, dashboard counts, preprocessing and dataset export.

## 17.3 · Bring existing projects and outputs inside

- [ ] Follow the [migration guide](../../.agents/skills/db-migration/SKILL.md). Keep current links working. Offer **Copy into project** per existing input folder with a disk estimate. Require fresh confirmation if read access is missing. Never copy every existing folder automatically.
- [ ] Map old directory IDs, paths and filenames to verified new files. Preserve class IDs, boxes, empty reviews, graph links, default selection and recipe history. Report missing or changed files for resolution. Switch references only after verification and retain the old mapping for recovery. Never delete the external originals.
- [ ] Route [image browsing](../../file_manager/project_images.py), summaries, prediction, export checks and batch jobs through one resolver for managed and linked inputs. Managed reads require project membership and no external folder prompt. Keep native permissions for links.
- [ ] Make project storage the default for new exports and processed folders. Offer **Save a copy elsewhere** through the existing destination picker. Resolve run, checkpoint, dataset and weight references after relocation, including paths serialized in job files. Keep immutable training inputs reproducible.
- [ ] Bring required weights into the workspace library with verified copies. Leave shipped assets and existing model folders intact. Offer to copy previously external exports. Show a portability checklist of unresolved dependencies before moving or backing up.
- [ ] Show the storage that removing a dataset or project would affect. Block removal during active jobs, warn about labels and dependent runs, and use recoverable Trash for owned files. Never remove external sources or weights still used elsewhere.

## 17.4 · Browse Kaggle inside the project

- [ ] Add **Browse Kaggle** inside Data. Search with pagination, sorting, size and license filters. Show owner, description, version, reported size, license, file list and source link when available. Flag datasets without supported images. The action names the destination, for example **Download to Tea leaf detection**.
- [ ] Put the official Kaggle integration behind a server-side adapter. Verify [dataset search, file listing and versioned downloads](https://github.com/Kaggle/kaggle-cli/blob/main/docs/datasets.md) with a small public dataset first. Use server-side Kaggle credentials when needed. Keep secrets out of browser storage, logs, project files and backups. Provide connection status and clear instructions for restricted datasets or required terms.
- [ ] Pin the chosen owner, dataset and version before transfer. Show license and space requirements, including temporary archive space. Download into the project's import job, bypassing Downloads. Limit archive expansion, entry counts and total bytes. Reject absolute paths, traversal, symlinks and duplicate destinations. Reuse the same staging, verification and indexing as local imports.
- [ ] Handle offline use, denied access, rate limits, interrupted transfers and insufficient space without losing existing datasets. Save provenance with the copy. Never auto-update a labeled dataset. Show a version change as a separate choice.

**Delivery check.** Download a pinned public version, disconnect, restart and label it. Verify that retrying does not duplicate the dataset and importing another version leaves earlier labels untouched. Test error cases with fixtures and keep live network tests opt-in.

## 17.5 · Move, back up and restore

| What changes | Expected result |
| --- | --- |
| The original Downloads folder moves or disappears | Imported files remain usable. External links show a reconnect action. |
| The whole workspace moves | Select its new location once. Verify identity and resolve managed files relative to the new root. |
| Only the SQLite file moves or disappears | Pause writes and locate the matching database and files, or restore a complete backup. SQLite alone cannot recreate missing images. |
| One project goes to another computer | Import a portable project archive into a fresh project and verify files before making it visible. |

- [ ] Add **Settings → Storage** with location, usage by project, free space, **Move workspace**, **Locate workspace**, **Back up workspace** and **Restore**. Block moves during imports, exports, training or other writes, including detached workers. Close database handles and use a consistent SQLite snapshot. Copy, verify and switch roots only after success. Keep the original until the user confirms cleanup.
- [ ] Keep the existing database backup and [metadata project file](../../shared/src/projectBundleSchema.ts) clearly labeled. Add a separate versioned portable archive containing metadata, managed files, labels, recipes, graph and a checksum manifest. Offer exports, run history, checkpoints and permitted weights with size estimates. Disclose omitted or linked dependencies. Exclude secrets, machine-specific grants and temporary files.
- [ ] Restore into staging, validate paths and checksums, remap conflicting IDs and verify project references. Never overwrite another workspace silently. Test a restore at a different absolute path with the old root inaccessible. Verify annotation, export, training, resume and History. A failed restore must leave the active workspace usable.

## Release order

Ship local copies and existing-project migration first, then Kaggle through the same importer. Complete relocation and restore tests before describing a workspace as portable. Update the Guide, feature inventory, architecture and backup instructions at each release. Run [repository checks](../../.agents/skills/verify/SKILL.md) on disposable workspaces, including disk-full, cancellation, restart, missing database and corrupted archive cases.
