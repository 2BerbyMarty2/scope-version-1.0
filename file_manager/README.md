# file_manager

Browses and manages the directories a project has been given access to: listing, reading,
writing, moving, copying, sending things to the Trash, revealing them in Finder/Explorer, and
the native folder and file picker dialogs. Python only. A browser can't get a real file path or open a
folder, so this is server-side by design. The Node server calls the read-only image bridge and the model-files bridge.

This file is written for agents and developers changing this folder. Read **Rules** before
editing anything.

## Do this first

```bash
.venv/bin/python -m unittest discover -s file_manager/tests -t .
```

The package and its tests need nothing beyond the standard library. Only `project_images.py` needs
Pillow - see `requirements.txt`.

```python
from file_manager import Directory, FileManager

fm = FileManager()
photos = Directory(path="~/Pictures/dataset", access="read")     # 'read', 'write' or 'both'

fm.list(photos, "")                          # {"status": "ok", "value": [FileEntry, ...]}
fm.read_json(photos, "labels/0001.json")     # {"status": "ok", "value": <parsed JSON>}

exports = Directory(path="~/Desktop/out", access="write")
fm.write_json(exports, "result.json", {"boxes": []})
fm.remove(exports, "old-result.json")        # sent to the Trash, never deleted for good
```

The local app uses [project_images.py](project_images.py) for folder confirmation and read-only image browsing through [the Node bridge](../server/src/ProjectImages.ts). Image reads and thumbnails require Pillow. Every method takes a `Directory` and a path relative to it; never a full path
built by the caller.

## Structure: one `FileManager`, built from mixins

Same idea as the `vision` package: one class, split across files by concern, each mixin
responsible for a piece of the API. Users only ever touch `FileManager`.

| File | Holds |
|---|---|
| `paths.py` | `Directory`, `PathSafetyMixin` (`_resolve`, `_assert_access` - Rules 1 and 2) |
| `browsing.py` | `BrowsingMixin`: `list`, `stat`, `exists`, `walk`, `search`, `read_bytes`, `read_text`, `read_json`, `folder_summary` |
| `writing.py` | `WritingMixin`: `create_folder`, `write_file`, `write_json`, `rename`, `move`, `copy` |
| `trash.py` | `TrashMixin`: `remove` (send to the OS Trash/Recycle Bin, per platform) |
| `desktop.py` | `DesktopMixin`: `reveal` (show in Finder/Explorer/the file manager), `pick_folder` (the native folder dialog), `pick_file` (the native file dialog) |
| `project_images.py` | not a mixin: the read-only command the Node server runs (`choose`, `list`, `thumbnail`, `image`, `inspect`), printing one JSON result. Tested from `server/test/project-images.test.ts` |
| `model_files.py` | not a mixin: the command the Node server runs to manage model files (`pick`, and `trash <models folder> <id>`, which only takes an ordinary folder directly inside it), printing one JSON result |
| `run_files.py` | not a mixin: `trash <runs folder> <run id>` sends one training run's folder to the Trash, printing one JSON result |
| `backup.py` | not a mixin: asks for the folder to save a database backup in, printing one JSON result |
| `commands.py` | `run`, `CommandResult` (a fixed argument list, no shell, a timeout); `quote_applescript_string`, `quote_powershell_string` |
| `status.py` | `ok`, `missing`, `denied`, `conflict`, `error`, `failed` - the five-status envelope every method returns |
| `tests/test_file_manager.py` | real-filesystem tests for paths/browsing/writing, `mock.patch`-based tests for the OS-command methods |

**A method exists in one mixin only.** `test_no_method_is_defined_in_two_mixins` fails if a
second copy appears, because the one earlier in the class list would silently win.

## Rules (do not break these; a test guards each)

1. **`_resolve(directory, relative_path)` is the only way any method touches a path**, and it
   never trusts its input: a `relative_path` with a NUL byte, that is itself absolute, or that
   starts with `~`, is refused; so is a `directory.path` that doesn't look like a full path.
   `directory.path` is realpath'd (`missing` if it's gone, `error` if it's a file, not a
   folder); the relative path is joined on and realpath'd too, and the result has to still be
   inside the directory's own realpath (`os.path.commonpath`) - this is what catches a symlink
   that leads outside, anywhere in the path, including a target that doesn't exist yet.
2. **Access is enforced strictly, with no convenience exceptions.** A `'write'` directory
   refuses every read method - `list` and `folder_summary` included - exactly as a `'read'`
   directory refuses every write method. `'both'` allows either.
3. **Never overwrite silently.** `create_folder`, `write_file`/`write_json` (without
   `overwrite=True`), `rename`, `move` and `copy` all return `conflict` instead of clobbering
   an existing target.
4. **Writes are atomic.** `write_file` writes to a temp file in the *same folder* as the
   target, then `os.replace`s it over the target; a failed write cleans up its own temp file.
5. **Nothing is ever permanently deleted.** `remove` only ever sends a file or folder to the
   operating system's own Trash/Recycle Bin. If no trash mechanism can be found, it returns
   `error` - it never falls back to a real delete.
6. **Every OS program runs through `commands.run`**: a fixed argument list (never a string,
   never built from unchecked input), no shell, a timeout, and a result that never mistakes
   stderr for success.
7. **Caps everywhere that could otherwise hang the app on a huge folder.** `walk`, `search`
   and `folder_summary` take `max_depth`/`max_entries` and report `truncated: True` rather
   than silently stopping; `walk` also guards against a symlink cycle by tracking the real
   folders it has already descended into.
8. **A method is defined in exactly one mixin.**
9. **`read_json` never raises on bad JSON.** Invalid content is `error`, not a traceback.

A real programming mistake (a wrong argument type, an unrecognised access value) still
raises - the statuses above are for conditions every caller has to expect, not a catch-all.

## Results

Every public method returns a dict instead of raising for an expected condition:

| `status` | Fields | Meaning |
|---|---|---|
| `ok` | `value` | it worked |
| `missing` | `message` | the thing, or an ancestor of it, isn't there |
| `denied` | `message` | the access rule refused it, or `_resolve` caught a path escape |
| `conflict` | `message` | the destination already exists and overwriting wasn't asked for |
| `error` | `message` | it was tried and failed unexpectedly |

## Method summary

`Directory(path, access)` - `access` is `'read'`, `'write'` or `'both'`. No `id`: which
project remembers this directory is the browser/Node side's business, not this package's.

| Method | Needs | Notes |
|---|---|---|
| `list(directory, path)` | read | one level, `FileEntry` list |
| `stat(directory, path)` | read | `missing` if absent |
| `exists(directory, path)` | read | always `ok`; absence is `False`, not `missing` |
| `walk(directory, path, max_depth=8, max_entries=5000)` | read | depth-first, capped, symlink-cycle-safe |
| `search(directory, path, query, max_results=200, max_depth=8)` | read | case-insensitive name match, built on `walk` |
| `read_bytes(directory, path, start=None, end=None)` | read | whole file or a byte range; an out-of-bounds range is `ok` with `range_satisfiable: False`, not an error |
| `read_text(directory, path, max_bytes=2_000_000, encoding="utf-8")` | read | `truncated: True` past the cap |
| `read_json(directory, path)` | read | `error` with a plain message on invalid JSON |
| `folder_summary(directory, path, max_depth=8, max_entries=5000)` | read | file/folder counts, total size, an extension breakdown |
| `create_folder(directory, path)` | write | recursive, idempotent; `conflict` if a file is there |
| `write_file(directory, path, data: bytes, overwrite=False)` | write | atomic; `missing` if the parent folder doesn't exist |
| `write_json(directory, path, value, overwrite=False)` | write | pretty-printed, then `write_file` |
| `rename(directory, path, new_name)` | write | same-folder only; `conflict` on a collision |
| `move(directory, path, to_path, overwrite=False)` | write | within one `Directory` only (see **Known gaps**) |
| `copy(directory, path, to_path, overwrite=False)` | write | within one `Directory` only |
| `remove(directory, path)` | write | to the OS Trash/Recycle Bin, never a real delete |
| `reveal(directory, path)` | none | shows it in Finder/Explorer/the file manager |
| `pick_folder(initial_path=None, title=None)` | none | the native folder dialog; `value: None` means the user canceled, not an error |
| `pick_file(initial_path=None, title=None)` | none | the native file dialog, with no type filter: the caller checks what was chosen |

`checkDirectory`/`diskSpace`/`homeSuggestions`-style helpers for validating a not-yet-assigned
path are not built yet - not needed until a page collects one.

## Recipes

**Add a method**: put it in the mixin it belongs with (or a new mixin if it's a new concern),
return a `status.py` envelope for every condition a caller has to expect, and add it to the
method table above and to `tests/test_file_manager.py`.

**Add an OS-specific branch** (another `remove`/`reveal`/`pick_folder`/`pick_file` case): follow
`platform.system().lower()` (`"darwin"` / `"windows"` / anything else treated as Linux) and
run programs only through `commands.run`; test it with `mock.patch("file_manager.<module>.run")`
and `mock.patch("platform.system", return_value=...)`, the same way `computer_diagnostics`'s
tests fake its own OS-command sections.

## Known gaps

- **Only the read-only image operations, `reveal`, `pick_file` and removing a model folder have a
  Node bridge.** Annotation can browse confirmed folders. General file browsing and output operations still need an app interface.
- **No `watch`.** Live updates need a persistent-connection design (SSE or similar) nothing
  else in this repo uses yet - left for the pass that adds the HTTP layer.
- **`move`/`copy` don't cross between two different assigned directories.** Both only work
  within one `Directory` for now.
- **`read_bytes` returns real bytes to a Python caller, not a stream.** How a future HTTP
  layer serves large files efficiently (streaming, `Range` requests reaching all the way
  through) is left for the pass that adds that layer; `range`/`range_satisfiable` are already
  shaped for it.
- **macOS trash via `osascript`** needs Finder scripting to be allowed for whatever runs this
  (System Settings → Privacy & Security → Automation) the first time.
- **Linux trash/reveal/pick-folder** depend on `gio`/`zenity`/`kdialog`/`xdg-open` being
  installed; a minimal install may have none of them, in which case the methods report
  `missing` (or, for `remove`, `error` - never a real delete) rather than guessing.
- **Reveal on Linux** opens the containing folder, not the specific item - there's no
  universal Linux equivalent of macOS/Windows "reveal and select."
- **Nothing here has been run on Windows or Linux.** The `darwin` branches have been checked
  against a real folder and a real Trash on this machine; the others are written the same way
  `computer_diagnostics`'s own Windows/Linux code is, but untested for real.

## Tests

`tests/test_file_manager.py`. Classes: `Resolve` (path safety), `Access` (the read/write
rule), `Browsing`, `Writing`, `Remove`, `Reveal`, `PickFolder`, `PickFile`, `TrashModelFolder` (`model_files.py`), `Structure` (one method per
mixin, public names importable). Path/browsing/writing tests run against a real temporary
directory; `Remove`/`Reveal`/`PickFolder`/`PickFile`/`TrashModelFolder` mock `commands.run` and `platform.system` so every
operating system's branch can be tested from any one of them.
