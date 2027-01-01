# `file_manager/` Functions & Usage

[← Back to Python Docs](README.md) · Source folder: [`file_manager/`](../../file_manager/)

Safe local filesystem operations, native OS folder/file pickers, paged project image browsing, staged dataset imports, YOLO label validation, portable archives, and OS Trash helpers.

- **Functions & methods:** 86 non-dunder (79 app-used · 7 library/test-only · 0 unused · **91.9% app usage**)

## Per-file usage

| File | Total | App-used | Library / Test-only | Unused | Usage % |
| --- | ---: | ---: | ---: | ---: | ---: |
| [`file_manager/backup.py`](../../file_manager/backup.py) | 2 | 2 | 0 | 0 | 100% |
| [`file_manager/browsing.py`](../../file_manager/browsing.py) | 12 | 9 | 3 | 0 | 75% |
| [`file_manager/commands.py`](../../file_manager/commands.py) | 4 | 4 | 0 | 0 | 100% |
| [`file_manager/dataset_files.py`](../../file_manager/dataset_files.py) | 2 | 2 | 0 | 0 | 100% |
| [`file_manager/dataset_import.py`](../../file_manager/dataset_import.py) | 13 | 13 | 0 | 0 | 100% |
| [`file_manager/desktop.py`](../../file_manager/desktop.py) | 12 | 12 | 0 | 0 | 100% |
| [`file_manager/model_files.py`](../../file_manager/model_files.py) | 3 | 3 | 0 | 0 | 100% |
| [`file_manager/paths.py`](../../file_manager/paths.py) | 3 | 3 | 0 | 0 | 100% |
| [`file_manager/portable_archive.py`](../../file_manager/portable_archive.py) | 3 | 3 | 0 | 0 | 100% |
| [`file_manager/project_images.py`](../../file_manager/project_images.py) | 7 | 7 | 0 | 0 | 100% |
| [`file_manager/run_files.py`](../../file_manager/run_files.py) | 2 | 2 | 0 | 0 | 100% |
| [`file_manager/status.py`](../../file_manager/status.py) | 6 | 6 | 0 | 0 | 100% |
| [`file_manager/trash.py`](../../file_manager/trash.py) | 5 | 5 | 0 | 0 | 100% |
| [`file_manager/writing.py`](../../file_manager/writing.py) | 7 | 3 | 4 | 0 | 43% |
| [`file_manager/yolo_labels.py`](../../file_manager/yolo_labels.py) | 5 | 5 | 0 | 0 | 100% |

## All functions & methods

### [`file_manager/backup.py`](../../file_manager/backup.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `pick` | [L18](../../file_manager/backup.py#L18) | App-used |
| `main` | [L30](../../file_manager/backup.py#L30) | Entrypoint |

### [`file_manager/browsing.py`](../../file_manager/browsing.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `_content_type` | [L27](../../file_manager/browsing.py#L27) | App-used |
| `_join_rel` | [L34](../../file_manager/browsing.py#L34) | App-used |
| `_entry` | [L42](../../file_manager/browsing.py#L42) | App-used |
| `BrowsingMixin.list` | [L79](../../file_manager/browsing.py#L79) | App-used |
| `BrowsingMixin.stat` | [L108](../../file_manager/browsing.py#L108) | App-used |
| `BrowsingMixin.exists` | [L126](../../file_manager/browsing.py#L126) | App-used |
| `BrowsingMixin.walk` | [L138](../../file_manager/browsing.py#L138) | App-used |
| `BrowsingMixin.search` | [L205](../../file_manager/browsing.py#L205) | App-used |
| `BrowsingMixin.read_bytes` | [L232](../../file_manager/browsing.py#L232) | App-used |
| `BrowsingMixin.read_text` | [L285](../../file_manager/browsing.py#L285) | Library / Test-only |
| `BrowsingMixin.read_json` | [L297](../../file_manager/browsing.py#L297) | Library / Test-only |
| `BrowsingMixin.folder_summary` | [L309](../../file_manager/browsing.py#L309) | Library / Test-only |

### [`file_manager/commands.py`](../../file_manager/commands.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `CommandResult.text` | [L31](../../file_manager/commands.py#L31) | App-used |
| `run` | [L37](../../file_manager/commands.py#L37) | App-used |
| `quote_applescript_string` | [L89](../../file_manager/commands.py#L89) | App-used |
| `quote_powershell_string` | [L97](../../file_manager/commands.py#L97) | App-used |

### [`file_manager/dataset_files.py`](../../file_manager/dataset_files.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `trash` | [L18](../../file_manager/dataset_files.py#L18) | App-used |
| `main` | [L30](../../file_manager/dataset_files.py#L30) | Entrypoint |

### [`file_manager/dataset_import.py`](../../file_manager/dataset_import.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `_inside` | [L31](../../file_manager/dataset_import.py#L31) | App-used |
| `_walk` | [L35](../../file_manager/dataset_import.py#L35) | App-used |
| `_check` | [L63](../../file_manager/dataset_import.py#L63) | App-used |
| `_collisions` | [L73](../../file_manager/dataset_import.py#L73) | App-used |
| `scan` | [L81](../../file_manager/dataset_import.py#L81) | App-used |
| `_copy_file` | [L116](../../file_manager/dataset_import.py#L116) | App-used |
| `copy` | [L137](../../file_manager/dataset_import.py#L137) | App-used |
| `_safe_archive_path` | [L189](../../file_manager/dataset_import.py#L189) | App-used |
| `extract` | [L201](../../file_manager/dataset_import.py#L201) | App-used |
| `derive` | [L308](../../file_manager/dataset_import.py#L308) | App-used |
| `_progress` | [L388](../../file_manager/dataset_import.py#L388) | App-used |
| `_stop` | [L392](../../file_manager/dataset_import.py#L392) | App-used |
| `main` | [L396](../../file_manager/dataset_import.py#L396) | Entrypoint |

### [`file_manager/desktop.py`](../../file_manager/desktop.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `_reveal_macos` | [L19](../../file_manager/desktop.py#L19) | App-used |
| `_reveal_windows` | [L29](../../file_manager/desktop.py#L29) | App-used |
| `_reveal_linux` | [L40](../../file_manager/desktop.py#L40) | App-used |
| `_pick_macos` | [L50](../../file_manager/desktop.py#L50) | App-used |
| `_pick_windows` | [L74](../../file_manager/desktop.py#L74) | App-used |
| `_pick_linux` | [L100](../../file_manager/desktop.py#L100) | App-used |
| `_pick_file_macos` | [L141](../../file_manager/desktop.py#L141) | App-used |
| `_pick_file_windows` | [L165](../../file_manager/desktop.py#L165) | App-used |
| `_pick_file_linux` | [L190](../../file_manager/desktop.py#L190) | App-used |
| `DesktopMixin.reveal` | [L233](../../file_manager/desktop.py#L233) | App-used |
| `DesktopMixin.pick_folder` | [L253](../../file_manager/desktop.py#L253) | App-used |
| `DesktopMixin.pick_file` | [L265](../../file_manager/desktop.py#L265) | App-used |

### [`file_manager/model_files.py`](../../file_manager/model_files.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `pick` | [L19](../../file_manager/model_files.py#L19) | App-used |
| `trash` | [L23](../../file_manager/model_files.py#L23) | App-used |
| `main` | [L35](../../file_manager/model_files.py#L35) | Entrypoint |

### [`file_manager/paths.py`](../../file_manager/paths.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `is_full_path` | [L45](../../file_manager/paths.py#L45) | App-used |
| `PathSafetyMixin._resolve` | [L52](../../file_manager/paths.py#L52) | App-used |
| `PathSafetyMixin._assert_access` | [L104](../../file_manager/paths.py#L104) | App-used |

### [`file_manager/portable_archive.py`](../../file_manager/portable_archive.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `pack` | [L19](../../file_manager/portable_archive.py#L19) | App-used |
| `unpack` | [L52](../../file_manager/portable_archive.py#L52) | App-used |
| `main` | [L147](../../file_manager/portable_archive.py#L147) | Entrypoint |

### [`file_manager/project_images.py`](../../file_manager/project_images.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `file_key` | [L19](../../file_manager/project_images.py#L19) | App-used |
| `choose` | [L24](../../file_manager/project_images.py#L24) | App-used |
| `pick` | [L37](../../file_manager/project_images.py#L37) | App-used |
| `_safe_rel` | [L46](../../file_manager/project_images.py#L46) | App-used |
| `folder_images` | [L53](../../file_manager/project_images.py#L53) | App-used |
| `run` | [L98](../../file_manager/project_images.py#L98) | App-used |
| `main` | [L232](../../file_manager/project_images.py#L232) | Entrypoint |

### [`file_manager/run_files.py`](../../file_manager/run_files.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `trash` | [L18](../../file_manager/run_files.py#L18) | App-used |
| `main` | [L30](../../file_manager/run_files.py#L30) | Entrypoint |

### [`file_manager/status.py`](../../file_manager/status.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `ok` | [L16](../../file_manager/status.py#L16) | App-used |
| `missing` | [L21](../../file_manager/status.py#L21) | App-used |
| `denied` | [L26](../../file_manager/status.py#L26) | App-used |
| `conflict` | [L31](../../file_manager/status.py#L31) | App-used |
| `error` | [L36](../../file_manager/status.py#L36) | App-used |
| `failed` | [L41](../../file_manager/status.py#L41) | App-used |

### [`file_manager/trash.py`](../../file_manager/trash.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `_remove_macos` | [L19](../../file_manager/trash.py#L19) | App-used |
| `_remove_windows` | [L35](../../file_manager/trash.py#L35) | App-used |
| `_remove_linux` | [L54](../../file_manager/trash.py#L54) | App-used |
| `_freedesktop_trash` | [L70](../../file_manager/trash.py#L70) | App-used |
| `TrashMixin.remove` | [L115](../../file_manager/trash.py#L115) | App-used |

### [`file_manager/writing.py`](../../file_manager/writing.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `WritingMixin.create_folder` | [L19](../../file_manager/writing.py#L19) | Library / Test-only |
| `WritingMixin.write_file` | [L39](../../file_manager/writing.py#L39) | Library / Test-only |
| `WritingMixin.write_json` | [L79](../../file_manager/writing.py#L79) | Library / Test-only |
| `WritingMixin.rename` | [L85](../../file_manager/writing.py#L85) | App-used |
| `WritingMixin.move` | [L113](../../file_manager/writing.py#L113) | Library / Test-only |
| `WritingMixin.copy` | [L117](../../file_manager/writing.py#L117) | App-used |
| `WritingMixin._move_or_copy` | [L121](../../file_manager/writing.py#L121) | App-used |

### [`file_manager/yolo_labels.py`](../../file_manager/yolo_labels.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `_parse_class_names` | [L19](../../file_manager/yolo_labels.py#L19) | App-used |
| `_match_image` | [L83](../../file_manager/yolo_labels.py#L83) | App-used |
| `_parse_yolo_file` | [L110](../../file_manager/yolo_labels.py#L110) | App-used |
| `scan_labels` | [L151](../../file_manager/yolo_labels.py#L151) | App-used |
| `main` | [L236](../../file_manager/yolo_labels.py#L236) | Entrypoint |
