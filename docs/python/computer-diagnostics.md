# `computer_diagnostics/` Functions & Usage

[← Back to Python Docs](README.md) · Source folder: [`computer_diagnostics/`](../../computer_diagnostics/)

Hardware, OS, GPU, storage, environment, OpenCV/PyTorch runtime diagnostics, and on-demand YOLO11n inference benchmarking.

- **Functions & methods:** 75 non-dunder (72 app-used · 3 library/test-only · 0 unused · **96.0% app usage**)

## Per-file usage

| File | Total | App-used | Library / Test-only | Unused | Usage % |
| --- | ---: | ---: | ---: | ---: | ---: |
| [`computer_diagnostics/__main__.py`](../../computer_diagnostics/__main__.py) | 1 | 1 | 0 | 0 | 100% |
| [`computer_diagnostics/commands.py`](../../computer_diagnostics/commands.py) | 4 | 3 | 1 | 0 | 75% |
| [`computer_diagnostics/devices.py`](../../computer_diagnostics/devices.py) | 7 | 7 | 0 | 0 | 100% |
| [`computer_diagnostics/diagnostics.py`](../../computer_diagnostics/diagnostics.py) | 15 | 14 | 1 | 0 | 93% |
| [`computer_diagnostics/environment.py`](../../computer_diagnostics/environment.py) | 7 | 7 | 0 | 0 | 100% |
| [`computer_diagnostics/gpu.py`](../../computer_diagnostics/gpu.py) | 9 | 9 | 0 | 0 | 100% |
| [`computer_diagnostics/image_diagnostics.py`](../../computer_diagnostics/image_diagnostics.py) | 5 | 4 | 1 | 0 | 80% |
| [`computer_diagnostics/macos.py`](../../computer_diagnostics/macos.py) | 1 | 1 | 0 | 0 | 100% |
| [`computer_diagnostics/optional_import.py`](../../computer_diagnostics/optional_import.py) | 1 | 1 | 0 | 0 | 100% |
| [`computer_diagnostics/privacy.py`](../../computer_diagnostics/privacy.py) | 2 | 2 | 0 | 0 | 100% |
| [`computer_diagnostics/status.py`](../../computer_diagnostics/status.py) | 5 | 5 | 0 | 0 | 100% |
| [`computer_diagnostics/storage_network.py`](../../computer_diagnostics/storage_network.py) | 9 | 9 | 0 | 0 | 100% |
| [`computer_diagnostics/system.py`](../../computer_diagnostics/system.py) | 9 | 9 | 0 | 0 | 100% |

## All functions & methods

### [`computer_diagnostics/__main__.py`](../../computer_diagnostics/__main__.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `main` | [L11](../../computer_diagnostics/__main__.py#L11) | Entrypoint |

### [`computer_diagnostics/commands.py`](../../computer_diagnostics/commands.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `CommandResult.text` | [L29](../../computer_diagnostics/commands.py#L29) | App-used |
| `run` | [L35](../../computer_diagnostics/commands.py#L35) | App-used |
| `run_cached` | [L93](../../computer_diagnostics/commands.py#L93) | App-used |
| `clear_cache` | [L114](../../computer_diagnostics/commands.py#L114) | Library / Test-only |

### [`computer_diagnostics/devices.py`](../../computer_diagnostics/devices.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `displays_from_system_profiler` | [L15](../../computer_diagnostics/devices.py#L15) | App-used |
| `parse_xrandr` | [L79](../../computer_diagnostics/devices.py#L79) | App-used |
| `DeviceDiagnostics.battery_info` | [L131](../../computer_diagnostics/devices.py#L131) | App-used |
| `DeviceDiagnostics.sensors_info` | [L163](../../computer_diagnostics/devices.py#L163) | App-used |
| `DeviceDiagnostics.display_info` | [L262](../../computer_diagnostics/devices.py#L262) | App-used |
| `DeviceDiagnostics.positive` | [L300](../../computer_diagnostics/devices.py#L300) | App-used |
| `DeviceDiagnostics.camera_info` | [L309](../../computer_diagnostics/devices.py#L309) | App-used |

### [`computer_diagnostics/diagnostics.py`](../../computer_diagnostics/diagnostics.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `planned_runs` | [L159](../../computer_diagnostics/diagnostics.py#L159) | App-used |
| `_get` | [L227](../../computer_diagnostics/diagnostics.py#L227) | App-used |
| `_value` | [L241](../../computer_diagnostics/diagnostics.py#L241) | App-used |
| `_text` | [L253](../../computer_diagnostics/diagnostics.py#L253) | App-used |
| `_availability` | [L258](../../computer_diagnostics/diagnostics.py#L258) | App-used |
| `_package` | [L267](../../computer_diagnostics/diagnostics.py#L267) | App-used |
| `ComputerDiagnostics._section` | [L317](../../computer_diagnostics/diagnostics.py#L317) | App-used |
| `ComputerDiagnostics._functions` | [L345](../../computer_diagnostics/diagnostics.py#L345) | App-used |
| `ComputerDiagnostics._requested` | [L430](../../computer_diagnostics/diagnostics.py#L430) | App-used |
| `ComputerDiagnostics._why_not` | [L455](../../computer_diagnostics/diagnostics.py#L455) | App-used |
| `ComputerDiagnostics._options` | [L484](../../computer_diagnostics/diagnostics.py#L484) | App-used |
| `ComputerDiagnostics.plan` | [L506](../../computer_diagnostics/diagnostics.py#L506) | App-used |
| `ComputerDiagnostics.full_report` | [L589](../../computer_diagnostics/diagnostics.py#L589) | App-used |
| `ComputerDiagnostics.save_json` | [L703](../../computer_diagnostics/diagnostics.py#L703) | Library / Test-only |
| `ComputerDiagnostics.summary` | [L731](../../computer_diagnostics/diagnostics.py#L731) | App-used |

### [`computer_diagnostics/environment.py`](../../computer_diagnostics/environment.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `EnvironmentDiagnostics.package_info` | [L35](../../computer_diagnostics/environment.py#L35) | App-used |
| `EnvironmentDiagnostics.python_packages` | [L102](../../computer_diagnostics/environment.py#L102) | App-used |
| `EnvironmentDiagnostics.command_version` | [L141](../../computer_diagnostics/environment.py#L141) | App-used |
| `EnvironmentDiagnostics.development_tools` | [L161](../../computer_diagnostics/environment.py#L161) | App-used |
| `EnvironmentDiagnostics.filesystem_info` | [L190](../../computer_diagnostics/environment.py#L190) | App-used |
| `EnvironmentDiagnostics.proxy` | [L235](../../computer_diagnostics/environment.py#L235) | App-used |
| `EnvironmentDiagnostics.environment_info` | [L248](../../computer_diagnostics/environment.py#L248) | App-used |

### [`computer_diagnostics/gpu.py`](../../computer_diagnostics/gpu.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `vendor_of` | [L29](../../computer_diagnostics/gpu.py#L29) | App-used |
| `metal_name` | [L59](../../computer_diagnostics/gpu.py#L59) | App-used |
| `memory_gb` | [L71](../../computer_diagnostics/gpu.py#L71) | App-used |
| `gpus_from_system_profiler` | [L93](../../computer_diagnostics/gpu.py#L93) | App-used |
| `gpus_from_nvidia_smi` | [L157](../../computer_diagnostics/gpu.py#L157) | App-used |
| `gpus_from_lspci` | [L204](../../computer_diagnostics/gpu.py#L204) | App-used |
| `gpus_from_cim` | [L238](../../computer_diagnostics/gpu.py#L238) | App-used |
| `GPUDiagnostics.system_gpus` | [L281](../../computer_diagnostics/gpu.py#L281) | App-used |
| `GPUDiagnostics.gpu_info` | [L346](../../computer_diagnostics/gpu.py#L346) | App-used |

### [`computer_diagnostics/image_diagnostics.py`](../../computer_diagnostics/image_diagnostics.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `ImageDiagnostics.opencv_info` | [L14](../../computer_diagnostics/image_diagnostics.py#L14) | App-used |
| `ImageDiagnostics.pytorch_info` | [L58](../../computer_diagnostics/image_diagnostics.py#L58) | App-used |
| `ImageDiagnostics.benchmark` | [L112](../../computer_diagnostics/image_diagnostics.py#L112) | App-used |
| `ImageDiagnostics.inference_benchmark` | [L284](../../computer_diagnostics/image_diagnostics.py#L284) | App-used |
| `ImageDiagnostics.dataset_info` | [L483](../../computer_diagnostics/image_diagnostics.py#L483) | Library / Test-only |

### [`computer_diagnostics/macos.py`](../../computer_diagnostics/macos.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `display_entries` | [L9](../../computer_diagnostics/macos.py#L9) | App-used |

### [`computer_diagnostics/optional_import.py`](../../computer_diagnostics/optional_import.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `try_import` | [L5](../../computer_diagnostics/optional_import.py#L5) | App-used |

### [`computer_diagnostics/privacy.py`](../../computer_diagnostics/privacy.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `hide_credentials` | [L12](../../computer_diagnostics/privacy.py#L12) | App-used |
| `hide_home` | [L28](../../computer_diagnostics/privacy.py#L28) | App-used |

### [`computer_diagnostics/status.py`](../../computer_diagnostics/status.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `ok` | [L28](../../computer_diagnostics/status.py#L28) | App-used |
| `missing` | [L39](../../computer_diagnostics/status.py#L39) | App-used |
| `failed` | [L50](../../computer_diagnostics/status.py#L50) | App-used |
| `skipped` | [L61](../../computer_diagnostics/status.py#L61) | App-used |
| `_with_time` | [L69](../../computer_diagnostics/status.py#L69) | App-used |

### [`computer_diagnostics/storage_network.py`](../../computer_diagnostics/storage_network.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `apfs_container` | [L26](../../computer_diagnostics/storage_network.py#L26) | App-used |
| `storage_group` | [L41](../../computer_diagnostics/storage_network.py#L41) | App-used |
| `whole_disk_usage` | [L55](../../computer_diagnostics/storage_network.py#L55) | App-used |
| `StorageNetworkDiagnostics.bytes_to_gb` | [L72](../../computer_diagnostics/storage_network.py#L72) | App-used |
| `StorageNetworkDiagnostics.bytes_to_mb` | [L79](../../computer_diagnostics/storage_network.py#L79) | App-used |
| `StorageNetworkDiagnostics.disk_of` | [L85](../../computer_diagnostics/storage_network.py#L85) | App-used |
| `StorageNetworkDiagnostics.storage_info` | [L139](../../computer_diagnostics/storage_network.py#L139) | App-used |
| `StorageNetworkDiagnostics.family_name` | [L315](../../computer_diagnostics/storage_network.py#L315) | App-used |
| `StorageNetworkDiagnostics.network_info` | [L324](../../computer_diagnostics/storage_network.py#L324) | App-used |

### [`computer_diagnostics/system.py`](../../computer_diagnostics/system.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `parse_cpuinfo_flags` | [L22](../../computer_diagnostics/system.py#L22) | App-used |
| `SystemDiagnostics.bytes_to_gb` | [L46](../../computer_diagnostics/system.py#L46) | App-used |
| `SystemDiagnostics.bytes_to_mb` | [L50](../../computer_diagnostics/system.py#L50) | App-used |
| `SystemDiagnostics.os_name` | [L54](../../computer_diagnostics/system.py#L54) | App-used |
| `SystemDiagnostics.system_info` | [L95](../../computer_diagnostics/system.py#L95) | App-used |
| `SystemDiagnostics.cpu_model` | [L151](../../computer_diagnostics/system.py#L151) | App-used |
| `SystemDiagnostics.cpu_info` | [L205](../../computer_diagnostics/system.py#L205) | App-used |
| `SystemDiagnostics.cpu_features` | [L287](../../computer_diagnostics/system.py#L287) | App-used |
| `SystemDiagnostics.memory_info` | [L392](../../computer_diagnostics/system.py#L392) | App-used |
