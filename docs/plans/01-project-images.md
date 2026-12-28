# 01 · Backend and real project images

**In progress.** The first deliverable is read-only image browsing. Preserve the existing development command and Device behavior. [Server modules](../../server/README.md) currently run through Vite, with [a read-only image bridge](../../server/src/ProjectImages.ts) to the Python file manager.

## 01.1 · Prove the file contract

- [x] Run the existing file manager tests. Create a temporary fixture with a portrait PNG, a landscape JPEG and a text file. Add a second root containing another photo with the same filename.
- [x] Add a Python entry point for a small set of operations covering folder selection, a bounded image listing, thumbnails and image reads. Use `FileManager.pick_folder`, `list` and `read_bytes` with a server-selected Directory and relative paths. Encode the bounded binary payload in the JSON reply. Return image bytes over HTTP.
- [x] Add a TypeScript runner beside [DiagnosticsRunner](../../server/src/DiagnosticsRunner.ts). Reuse [process helpers](../../server/src/process.ts) for interpreter selection and fixed commands. Validate replies, limit output size and handle a missing interpreter, cancellation and timeout.
- [x] Write a Node-to-Python contract test. List only the two images, decode each thumbnail and verify its orientation and identity. Confirm a write-only root yields no readable content.

## 01.2 · Establish local storage and access

- Moved to [08.2](08-project-restructure.md): the loopback-only Fastify service behind Vite’s `/api` proxy. Phase 01 can finish on the current Vite plugins.
- [x] Store projects in SQLite outside version control. Record the location in Development and keep browser preferences separate.
- [x] Store annotation revisions. Back up the database before a migration.
- [x] Store durable directory grants: a confirmed folder is remembered for reading until it is forgotten, unassigned or the project deleted.
- [x] Offer an explicit import of `scope-projects` v3. Preserve IDs, creation dates, assignments and default directories. Preview duplicates, leave existing browser data intact and make repeat imports safe. Inspect any existing `data/projects.json` before proposing a separate legacy import.
- [x] Wire description, purpose and tags through the [project form](../../client/src/components/projects/ProjectFormDialog.tsx), project schema and storage. Reopen the edit dialog to verify each field.
- [ ] Let a user select a folder and confirm access mode. Reconfirm imported paths locally. Resolve grants on the server, check access on each operation and revoke access on unassignment. Never treat an editable browser path as proof of permission.

## 01.3 · Replace sample tiles

- [x] Return paged entries with filename and source revision from the folder’s immediate children. Key identity by project, directory and filename. Flag replaced files before reusing labels.
- [x] Keep saved labels when a directory is removed and re-added, its path changes or an image is renamed. Reconnect them by file identity or identical content.
- [x] Connect [AnnotationTab](../../client/src/pages/project/AnnotationTab.tsx) and [project settings](../../client/src/pages/project/SettingsTab.tsx). Load the readable default, show thumbnails, then decode the selected image. Display its actual aspect ratio. Ignore replies from closed folder views.
- [x] Show empty, offline, denied, corrupt and missing states with recovery actions. Warn before leaving changes that cannot be recovered and clear the old selection when switching images.

## Current implementation

The image browser runs in the existing Vite development and preview servers. Native confirmation opens a read-only grant scoped to the confirmed folder. The editor releases the grant when leaving the workspace or changing folders. Open grants are kept in memory; the confirmed folder is remembered in SQLite (`folder_grants`) and only ever reopened for reading. The first version supports PNG, JPEG and WebP images in the immediate folder. The Node/Python contract test and Chrome workflow passed with disposable files. Chrome used a simulated picker response.

## Acceptance and recovery

Restart the service, reopen the imported project and select both same-named images. Verify distinct pixels and untouched sources. Revoke one folder and confirm old image links lose access. Cancel the picker and verify no grant was created. Simulate a failed import and confirm the previous database and browser records remain usable.

Project records use the existing loopback Vite workflow. Storage defaults to `data/.scope/projects.sqlite`. Open grants still expire when the editor closes; a remembered folder gets a new one without the picker. The v1 data file has a different schema and remains outside the browser import.
