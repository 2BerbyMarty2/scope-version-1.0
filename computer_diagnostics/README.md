# computer_diagnostics

Read-only report on the computer S.C.O.P.E. runs on: OS, CPU, memory, GPU, storage, network, battery, displays, Python packages, dev tools, environment, OpenCV/PyTorch, an image-processing speed test, and (only when asked for) a timing of a real YOLO model. Python only. Output is one JSON object with a fixed, versioned shape.

This file is written for agents and developers changing this folder, or reading its output (the Device tab). Read **Rules** before editing anything.

## Do this first

Run everything from the **repo root**, with the project's venv (`.venv/bin/python`).

```bash
.venv/bin/python -m computer_diagnostics                    # the report: JSON on stdout, nothing else on stdout
.venv/bin/python -m computer_diagnostics --plan             # what a report WOULD run, as JSON. Runs nothing (about 50 ms)
.venv/bin/python -m computer_diagnostics --no-benchmark --summary     # short text instead of JSON

# tests (5-40 s; two of them really import PyTorch)
.venv/bin/python -m unittest discover -s computer_diagnostics/tests -t .
```

| Flag | Effect | Default |
|---|---|---|
| `--plan` | print what a report with these options would run; run none of it | off |
| `--only a,b,c` | only these sections (names in **Report schema**); quick ones first, slow ones later | all |
| `--summary` | print a short text summary instead of the JSON | off |
| `--no-benchmark` | skip the image-processing speed test (about half a second) | benchmark runs |
| `--inference-benchmark` | also time a small YOLO model (YOLO11n, 640 px) on the processor and graphics card through Ultralytics: **loads them for several seconds** | off |
| `--disk-of FOLDER` | also report the space on the disk that holds FOLDER, under `storage.paths` (repeat the flag for more folders) | none |
| `--cameras` | also look for cameras (**switches them on**) | off |
| `--private` | include host name, user name, real home path, IP addresses | off |
| `--raw` | include long raw text (OpenCV build information) and macOS's internal system volumes | off |
| `--output FILE` | write the JSON to FILE, print nothing | print to stdout |

Exit code is `0` even when sections failed (check `sections_with_errors`); `2` for a bad option, such as an unknown section name. Timing: about 2-4 s warm, up to about 12 s cold. Each section reports its own `elapsed_ms`.

```python
from computer_diagnostics import ComputerDiagnostics

d = ComputerDiagnostics()
plan = d.plan(include_cameras=False)                  # dict, runs nothing
report = d.full_report(include_benchmark=False, sections=["cpu", "memory"])   # dict; also kept in d.results
print(d.summary())                                    # uses d.results, or builds one without the benchmark
d.save_json("out.json", include_benchmark=False)      # always reads afresh; takes full_report's options
d.image.dataset_info("/path/to/images")               # NOT a section; decodes every image (decode=False: header only)
```

## Using it from the Device tab (already wired)

The Device page shows it as the **Detailed report**. The path a request takes:

| Step | File |
|---|---|
| The panel: consent, two-part loading, one card per section | `client/src/components/diagnostics/` (`DiagnosticsDetails.tsx`, `sections.tsx`, `parts.tsx`) |
| State (`diagnosticsAllowed`, `diagnosticsPlan`, `diagnostics`, `readingDiagnostics`, `speedNote`) and `useEffective()` | `client/src/store/device.ts` |
| Fetch and check | `client/src/device/DeviceInspector.ts` (`readDiagnosticsPlan`, `readDiagnostics`, `readModelSpeed`) and `client/src/device/diagnostics.ts` (Zod schemas, one per section) |
| Which source wins for each figure | `client/src/device/merge.ts` (pure functions; `server/test/merge.test.ts`) |
| HTTP: `GET /api/diagnostics/plan`, `GET /api/diagnostics?part=quick\|slow`, `GET /api/diagnostics/speed` | `server/src/routes/system-info.ts` |
| Runs this module | `server/src/DiagnosticsRunner.ts` (`--plan`; `--only <names> --disk-of <models folder>`; `--only inference_benchmark --inference-benchmark` for the speed test; never `--cameras`, `--private` or `--raw`) |

How it behaves, so a change here keeps it that way:

1. **Ask first.** The user sees each section's `title` and `description`, and under "The programs it would run" the `runs` from the plan. They have to agree (saved as `diagnosticsAllowed`) before anything is read.
2. **Quick part, then slow part.** The server picks the sections from the plan's `slow` flags (`gpu`, `development_tools`, `pytorch` today). Cards for the quick ones fill in first; the slow ones say "Reading…".
3. **Each section is checked on its own** against `SECTION_SCHEMAS` in `client/src/device/diagnostics.ts` (snake_case, as this module writes it). A section in a shape the page doesn't know becomes an error card for that section only. A section the page has never heard of is left out.
4. **Cameras and private details are never asked for.** The server has no way to pass `--cameras` / `--private` on, and the request cannot carry them. They would need their own, separate consent.
5. **The model timing is only run when the user presses "Run speed test"** (`inference_benchmark` is switched off unless `--inference-benchmark`), through `GET /api/diagnostics/speed`, one at a time, never kept.

**When you change a section's shape in this module**, change the page too: the section's schema in `client/src/device/diagnostics.ts`, and its drawing function in `client/src/components/diagnostics/sections.tsx`. `server/test/diagnostics.contract.test.ts` runs this module against those schemas and fails if the page can't read what it prints (`node --test server/test/*.test.ts` from the repo root). **When you add a section**, it also needs a schema and a drawing function, or the same test fails.

**This module is the first source of facts about the computer.** The page knows the computer from three places and `merge.ts` picks, figure by figure, the first that has a value: **this module (Python) > the server's `SystemInspector` > the browser.** Once the user has agreed to the Detailed report, the operating system name, processor model and cores, exact memory, graphics cards, free disk space (of the models folder) and the Python / PyTorch / Ultralytics install come from here and feed the "This computer" card, the OS tabs and the compatibility checks. The server's System details and the browser's readings stay as the fallback (and System details is only shown when Python could not run; More details keeps only what only a browser knows: WebGPU, WebAssembly features, JS heap, ...). A field this module leaves out or cannot read falls back to the next source rather than blanking. **A change here that makes a figure wrong therefore changes the compatibility verdicts**, so keep the units (GB, not GiB), and the meaning of `None` (not known), as documented below.

**The speed test uses a real model.** `inference_benchmark` times YOLO11n (built from its config, so nothing is downloaded) on the processor and, when there is one, the graphics card (`cuda`, else Apple `mps`); `effective_gflops` is the model's GFLOPs divided by the median time, in the same unit the browser's matrix test reports, so `data/compat.ts` scales other models by it (factor 1, where the browser's numbers need guessed factors of 20 and 1.5). When it can't run (`missing`: no PyTorch or Ultralytics), the page runs the browser's test instead and says why (`speedNote`).

## Rules (do not break these; a test guards each)

1. **A failing section must never lose the report.** `ComputerDiagnostics._section` turns an exception into `{"status": "error", "message": "Type: text"}`. Inside a method, still catch the failures you expect and return what you did read.
2. **A section that cannot be read here raises `Unavailable("what is missing")`** (`status.py`) so it becomes `{"status": "missing", ...}`. Do not return `None`, `{"available": false}` or an empty result for that.
3. **No camera access unless `include_cameras` is true.** Opening a camera turns it on and can prompt the user. Always `release()` in a `finally`.
4. **Nothing identifying by default.** No host name, user name, IP address, or raw home path. Use `privacy.hide_home(text, include_private)` for every path and `privacy.hide_credentials(url)` for every URL-like value. **Hardware (MAC) addresses, serial numbers and proxy passwords are never included, not even with `--private`.**
5. **Parse tool output through a whitelist of fields.** `system_profiler -json` carries display serial numbers and product ids: `gpus_from_system_profiler` and `displays_from_system_profiler` copy named fields only. Never pass a raw entry into the report.
6. **Never write to stdout from library code** (no `print`). The CLI relies on stdout being only the JSON. Only `__main__.py` prints.
7. **Run programs only through `commands.run` / `run_cached`**: a fixed argument list, a timeout, no shell, and never from user input. Its result says `ok`; error text (stderr) is never a result.
8. **Import optional packages with `try_import(name)`** (`optional_import.py`), never at module top level, and never to read a version. A broken install raises `OSError` and other errors, not just `ImportError`. Read versions with `EnvironmentDiagnostics.package_info` (package metadata; imports nothing).
9. **Relative imports only** (`from .system import ...`). The folder is a package; `from system import ...` breaks it.
10. **Everything returned must be JSON-serialisable** (dict, list, str, int, float, bool, None). `default=str` in `json.dump` is only a safety net.
11. **`None` means "not known".** Never report `false` for something that was not checked (see `cpu_features`).
12. **Tests never touch real hardware, cameras or network.** Use fakes (`mock.patch`), as `tests/test_diagnostics.py` does. Only `RealMachine` runs the real report.
13. **The only file this folder writes is a report**: `save_json()` or `--output`. `computer_diagnostics.json` is in `.gitignore`.

## File map

| File | What it holds | Reads |
|---|---|---|
| `diagnostics.py` | `ComputerDiagnostics` (`full_report`, `plan`, `summary`, `save_json`); `SECTIONS` (the one list that drives both `full_report` and `plan`) | calls every class below |
| `status.py` | `SCHEMA_VERSION`, `Unavailable`, the `ok` / `missing` / `failed` / `skipped` envelopes | |
| `commands.py` | `run`, `run_cached`, `CommandResult` | subprocess |
| `system.py` | `SystemDiagnostics` (`system_info`, `os_name`, `cpu_model`, `cpu_info`, `cpu_features`, `memory_info`) | `platform`, `psutil`, `sysctl` (macOS), `/proc/cpuinfo` (Linux), optional `cpuinfo` |
| `gpu.py` | `GPUDiagnostics` (`system_gpus`, `gpu_info`) and the parsers `gpus_from_*` | `system_profiler -json` (macOS), `lspci -mm` (Linux), PowerShell CIM (Windows), `nvidia-smi`, `torch`, optional `pyopencl` |
| `macos.py` | `display_entries()`: the shared, cached `system_profiler SPDisplaysDataType -json` | |
| `storage_network.py` | `StorageNetworkDiagnostics` (`storage_info`, `network_info`); `apfs_container`, `whole_disk_usage`, `disk_of` | `psutil`, `os.statvfs` |
| `devices.py` | `DeviceDiagnostics` (`battery_info`, `sensors_info`, `display_info`, `camera_info`), `parse_xrandr` | `psutil`, `system_profiler` / `xrandr --query`, `cv2.VideoCapture` |
| `environment.py` | `EnvironmentDiagnostics` (`python_packages`, `package_info`, `development_tools`, `filesystem_info`, `environment_info`) | package metadata, `shutil.which`, `<tool> --version`, `os.environ` |
| `image_diagnostics.py` | `ImageDiagnostics` (`opencv_info`, `pytorch_info`, `benchmark`, `inference_benchmark`, `dataset_info`) | `cv2`, `torch`, `ultralytics`, `numpy`, `PIL` |
| `privacy.py`, `optional_import.py` | `hide_home`, `hide_credentials`, `try_import` | |
| `__main__.py` | `main(argv)`: the CLI | |
| `tests/test_diagnostics.py` | fakes, plus one real run on this machine | |

`psutil` is needed by most sections (without it they are `missing`). Everything else is optional and only adds detail. See `requirements.txt`.

## Report schema (`schema_version` 1)

```json
{
  "schema_version": 1,
  "timestamp": "2026-09-20T14:00:00",
  "platform": "darwin",
  "options": {"include_benchmark": true, "include_cameras": false, "include_private": false, "include_raw": false,
              "include_inference_benchmark": false, "disk_paths": []},
  "sections": { "<name>": <section envelope>, ... },
  "sections_with_errors": ["<name>", ...],
  "elapsed_ms": 2325
}
```

`platform` is `platform.system().lower()`: `darwin`, `linux` or `windows` (Node says `win32`).

**Every requested section is in `sections`, as exactly one of these:**

| `status` | Fields | Meaning |
|---|---|---|
| `ok` | `value`, `elapsed_ms` | it was read |
| `missing` | `message`, `elapsed_ms` | it cannot be read here (a package or tool is missing, or the OS has nothing to read) |
| `error` | `message`, `elapsed_ms` | it raised; the other sections are fine. Listed in `sections_with_errors` |
| `skipped` | `message` | not run on purpose (cameras unless `--cameras`; the speed test with `--no-benchmark`) |

A partly failed section is still `ok`: its `value` has `error` / `errors` / `warnings` for the failed part and the rest of the data (`cpu`, `storage`, `sensors`, `gpu`, `camera`, `opencv`, `pytorch`). A **broken install** is data, not a failure: `pytorch` is `ok` with `{"installed": true, "importable": false, "error": "..."}`; a missing package is `{"installed": false}`.

**The sections** (report order; `slow` ones import PyTorch or run many programs):

| Name | `value` (abbreviated) |
|---|---|
| `system` | `os, os_name` ("macOS 26.4.1", "Windows 11", the distro's `PRETTY_NAME`), `os_release, os_version, architecture, processor, platform, python_version, python_implementation, python_executable, current_directory, boot_time, timezone` (+ `hostname, user` if private) |
| `cpu` | `model` (the real name, or null), `architecture, physical_cores, logical_cores, usage_percent` (mean of `per_core_usage`, one sample), `per_core_usage[], frequency{current_mhz,min_mhz,max_mhz}, load_average[]`, `errors{}?` |
| `cpu_features` | `flags[], flags_source` (`py-cpuinfo` / `/proc/cpuinfo` / `architecture` / null), `simd{SSE, SSE2, SSE3, AVX, AVX2, AVX512, NEON}` each `true`, `false` or **`null` (not known)** |
| `memory` | `ram{total_bytes,total_gb,available_*,used_*,free_*,usage_percent}, swap{total_gb,used_gb,free_gb,usage_percent}` |
| `gpu` (slow) | `gpus[{name, vendor, source, memory_gb?, cores?, shared_memory?, metal?, driver?, cuda_driver_version?}]`, `cuda{available, version, devices[]}` (PyTorch's view), `mps{available,built}`, `metal{available (null = unknown), version}`, `opencl{available}`, `pytorch{...}`, `warnings[]?` |
| `storage` | `partitions[{device, mountpoint, mountpoints[], filesystem, total_gb, used_gb, free_gb, usage_percent}]` (one entry per disk), `paths[{path, total_gb, used_gb, free_gb, usage_percent} \| {path, error}]` (only for `--disk-of`; the disk holding each folder), `io{disk:{read_mb,write_mb,read_operations,write_operations}}`. **On macOS (APFS) `used_gb` is `total − free`**, not the volume's own usage: free space is shared by the whole container, so per-volume `used` looks like 32% used on a disk that is 95% full. |
| `network` | `interfaces{name:{status, speed_mbps, address_families[]}}` (+ `addresses[]` if private), `traffic{name:{bytes_sent,...}}` (+ `hostname` if private) |
| `battery` | `{present, percentage, charging, seconds_remaining}` or `{"present": false}` |
| `sensors` | `temperatures{}, fans{}, supported{temperatures, fans}` (false = this OS offers none, as on macOS), `errors{}?` |
| `display` | `{displays: [{name, resolution, native_resolution?, refresh_hz, main, built_in?, retina?}]}` |
| `camera` | skipped unless `--cameras`; then `{count, cameras[{index,width,height,fps}], errors[]?}` |
| `python_packages` | `{module_name: {installed, distribution?, version, location}}` for numpy, scipy, cv2, PIL, pandas, sklearn, torch, torchvision, ultralytics, tensorflow, keras, matplotlib, psutil, cpuinfo, pynvml, pyopencl |
| `development_tools` (slow) | `{tool: {installed, path, version}}` (`version` is the first line) for git, gcc, clang, cmake, make, node, npm, java, go, rustc, docker |
| `filesystem` | `{current_directory, home, root: {path, exists, readable, writable, executable}}` |
| `environment` | `shell, path, virtual_environment, conda_environment, http_proxy, https_proxy, no_proxy` (+ `home, user` if private) |
| `opencv` | `installed, version, threads, optimized, opencl` (+ `build_information` with `--raw`) |
| `pytorch` (slow) | `installed, version, cuda_available, cuda_version, cuda_device_count, mps{built,available}` |
| `image_processing_benchmark` | skipped with `--no-benchmark`; else `{resolution[w,h], iterations, threads, results{op:{total_seconds, average_seconds, median_seconds, best_seconds, operations_per_second}}}` |
| `inference_benchmark` (slow) | skipped unless `--inference-benchmark`; else `{model: "yolo11n", weights: "random: only the speed is measured" (built from the config), image_size, model_gflops (null if not known), torch_threads, devices[{device: "cpu"\|"cuda"\|"mps", name, runs, median_ms, best_ms, effective_gflops} \| {device, name, error}]}`. Times each device for `runs` (10) runs or `budget_seconds` (15), at least 3, after 2 warm-up runs. `missing` when PyTorch or Ultralytics isn't installed. It sets `YOLO_OFFLINE=true` first, because importing Ultralytics otherwise makes DNS lookups to check the internet (`one.one.one.one`, `dns.google`). |

**The plan** (`--plan`, `ComputerDiagnostics.plan(...)`, same options as `full_report`; a section that is switched off still lists what it *would* run, with a `reason`):

```json
{"schema_version": 1, "platform": "darwin", "options": {...},
 "private_adds": [], "raw_adds": [],
 "sections": [{"name": "gpu", "title": "Graphics", "description": "...", "slow": true, "included": true,
               "runs": ["system_profiler SPDisplaysDataType -json", "nvidia-smi ...", "import torch"]},
              {"name": "camera", "title": "Cameras", "description": "...", "slow": false, "included": false, "runs": [], "reason": "..."}]}
```

**Reading a section safely:** check `status` first; use `_get(section, "a", "b", default=None)` (in `diagnostics.py`) rather than `report[...][...]`.

## Privacy: what appears when

| Data | Default | `--private` |
|---|---|---|
| host name (`system`, `network`) | absent | present |
| user name (`system.user`, `environment.user`), `environment.home` | absent | present |
| home directory in paths | shown as `~` | real path |
| IP addresses, netmask, broadcast | absent (only `address_families`) | `interfaces.*.addresses[]` |
| hardware (MAC) addresses, display serial numbers and ids | **never** | **never** |
| proxy user name and password | `***@host` | `***@host` |
| `python_packages.*.location` | `~` form | still `~` form |

## Recipes

**Add a section**
1. Write a method that returns a JSON-serialisable dict. Catch expected failures inside it and return partial data; raise `Unavailable("...")` if it cannot be read at all here.
2. Add an entry to `SECTIONS` (`diagnostics.py`): `name`, `title`, `description`, `slow`. Add the function to `ComputerDiagnostics._functions`. If it runs programs, add them to `planned_runs`. A test fails if the list and the functions drift apart.
3. Optional package: `module, problem = try_import("x")`; if `problem`, raise `Unavailable` or return `problem` as data.
4. Anything identifying: apply Rules 4 and 5.
5. Add a fake-based test, then add the section to the schema table above.

**Add a private-only field**: add it inside `if include_private:` in the method (`system_info`, `network_info`, `environment_info` show the pattern) and add a row to the privacy table.

**Call it from the Node server**: see `server/src/DiagnosticsRunner.ts`: `execFile(python, ["-m", "computer_diagnostics", "--only", "cpu,memory,..."], { cwd: repoRoot })`, `JSON.parse(stdout)`, then read each section's `status`. stderr may carry library warnings; ignore it. Allow at least 30 s on a cold start.

## Known gaps (treat these as unreliable)

- **GPUs on Linux and Windows without an NVIDIA card** have a name and vendor but no memory (`lspci` does not know it; Windows' adapter memory is capped at 4 GB and is not read). NVIDIA cards use `nvidia-smi` on every OS (name, memory, driver, CUDA the driver supports). On macOS the card, core count and Metal version come from `system_profiler`.
- `cpu.model` on Windows is `platform.processor()` text (for example `Intel64 Family 6 Model 158 ...`). On ARM Linux it may be null (`/proc/cpuinfo` has no model name).
- `cpu_features.simd` is `null` on Intel Macs and on Windows unless the optional `py-cpuinfo` is installed. Linux and 64-bit ARM are known.
- `storage` hides macOS's system volumes with a fixed list of mount prefixes (`INTERNAL_MOUNT_PREFIXES`); a new kind of internal volume would show up until it is added. Use `--raw` to see them all.
- `battery`, `sensors`: psutil offers no temperatures or fans on macOS and Windows (`sensors.supported` says so).
- The benchmark times raw `cv2` on one generated picture, not `vision.ImageProcessor`, so it is a rough guide.
- `inference_benchmark` has been run on **one machine (an Apple M3, CPU and MPS)**. The CUDA path is untested, and the figures are for one small model, so scaling them to larger models (`data/compat.ts`) is an estimate that is good to within a factor of a few, not a promise. The browser's matrix-multiply test, used when this can't run, still needs guessed factors.
- **Nothing here has been run on Windows or Linux**: their parsers (`lspci`, PowerShell CIM, `/proc/cpuinfo`, `xrandr`) are tested on sample output only. The Device page now trusts this module first on every OS, so run it there before relying on the compatibility verdicts. `SystemInspector` (`server/src/SystemInspector.ts`) remains as the fallback and overlaps with this module by design.

## Tests

`tests/test_diagnostics.py`. Classes: `Sections` (isolation, summary), `Contract` (statuses, versions, timings), `Selection`, `Plan`, `Cameras`, `Processor`, `Graphics`, `Displays`, `Storage`, `Sensors`, `Tools`, `Benchmark`, `Commands`, `SaveJson`, `Privacy`, `RealMachine` (runs the real report, and `python -m computer_diagnostics` in a subprocess), `Packages`, `Datasets`, `OperatingSystem`, `DiskOfAFolder`, `ModelSpeed` (fakes for torch and Ultralytics; no model is loaded), `Options`, `Cli`. Helpers to reuse instead of writing new fakes: `fast_diagnostics()` (slow sections stubbed), `ok_sections(**values)` (a results dict), `broken_torch()` (a PyTorch whose import raises `OSError`), `fake_capture()` (a fake camera).
