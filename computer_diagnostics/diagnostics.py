import json
import platform
import time
from datetime import datetime

from . import status
from .devices import DeviceDiagnostics
from .environment import DEVELOPMENT_TOOLS, VERSION_ARGUMENTS, EnvironmentDiagnostics
from .gpu import NVIDIA_QUERY, GPUDiagnostics
from .image_diagnostics import ImageDiagnostics
from .privacy import hide_home
from .status import SCHEMA_VERSION, Unavailable
from .storage_network import StorageNetworkDiagnostics
from .system import SystemDiagnostics

CAMERA = "camera"

BENCHMARK = "image_processing_benchmark"

INFERENCE = "inference_benchmark"

# What the report has, in order. This one list drives full_report() and plan(),
# so what a plan says will run is what runs. "slow" marks the sections that can
# take seconds (they import PyTorch or run many programs), so a reader can ask
# for the quick ones first.
SECTIONS = (
    {
        "name": "system",
        "title": "Operating system",
        "description": "The operating system, its version, the Python that is running and the boot time.",
        "slow": False,
    },
    {
        "name": "cpu",
        "title": "Processor",
        "description": "Model, cores, speed, load and usage (usage is measured for half a second).",
        "slow": False,
    },
    {
        "name": "cpu_features",
        "title": "Processor features",
        "description": "Which SIMD instruction sets (SSE, AVX, NEON) the processor has.",
        "slow": False,
    },
    {
        "name": "memory",
        "title": "Memory",
        "description": "Memory and swap: total, used and available.",
        "slow": False,
    },
    {
        "name": "gpu",
        "title": "Graphics",
        "description": "Graphics cards, and whether PyTorch can use CUDA, Apple's MPS or Metal.",
        "slow": True,
    },
    {
        "name": "storage",
        "title": "Storage",
        "description": "Disks and their free space, and how much they have read and written.",
        "slow": False,
    },
    {
        "name": "network",
        "title": "Network",
        "description": "Network interfaces, whether they are up, and how much they have sent and received.",
        "slow": False,
    },
    {
        "name": "battery",
        "title": "Battery",
        "description": "Charge level and whether it is charging.",
        "slow": False,
    },
    {
        "name": "sensors",
        "title": "Sensors",
        "description": "Temperatures and fan speeds, where the operating system offers them.",
        "slow": False,
    },
    {
        "name": "display",
        "title": "Displays",
        "description": "The connected displays, their size and refresh rate.",
        "slow": False,
    },
    {
        "name": CAMERA,
        "title": "Cameras",
        "description": "Which cameras are there. This opens each one briefly, which switches it on and can ask for permission, so it is off unless asked for.",
        "slow": False,
    },
    {
        "name": "python_packages",
        "title": "Python packages",
        "description": "Which packages (numpy, OpenCV, PyTorch, ...) are installed and their versions, read from package metadata without importing them.",
        "slow": False,
    },
    {
        "name": "development_tools",
        "title": "Development tools",
        "description": "Which developer tools (git, node, docker, ...) are installed and their versions.",
        "slow": True,
    },
    {
        "name": "filesystem",
        "title": "Folder permissions",
        "description": "Whether the current folder, the home folder and the root can be read and written.",
        "slow": False,
    },
    {
        "name": "environment",
        "title": "Environment",
        "description": "The shell, the PATH, the active virtual environment and proxy settings (proxy passwords are never included).",
        "slow": False,
    },
    {
        "name": "opencv",
        "title": "OpenCV",
        "description": "OpenCV's version and how it is set up (threads, optimisations).",
        "slow": False,
    },
    {
        "name": "pytorch",
        "title": "PyTorch",
        "description": "PyTorch's version and whether it can use CUDA or Apple's MPS.",
        "slow": True,
    },
    {
        "name": BENCHMARK,
        "title": "Image processing speed",
        "description": "Times a few OpenCV steps on a generated 1920 x 1080 picture (about half a second).",
        "slow": False,
    },
    {
        "name": INFERENCE,
        "title": "Model speed",
        "description": "Times a small YOLO model (YOLO11n at 640 pixels) on the processor and the graphics card, with Ultralytics, the software S.C.O.P.E. runs its models with. It loads them for several seconds, so it only runs when asked for.",
        "slow": True,
    },
)

SECTION_NAMES = tuple(section["name"] for section in SECTIONS)

# What --private adds, and what --raw adds, in words for the person who is asked.
PRIVATE_ADDS = [
    "host name",
    "user name",
    "IP addresses",
    "the real home directory path",
]

RAW_ADDS = [
    "OpenCV build information",
    "macOS system volumes",
]


def planned_runs(name, system):
    """
    What a section runs or reads outside Python, in the words shown to
    the user before they agree. system is platform.system().
    """

    if name == "cpu":

        return {
            "Darwin": ["sysctl -n machdep.cpu.brand_string"],
            "Linux": ["read /proc/cpuinfo"],
        }.get(system, [])

    if name == "cpu_features":

        return ["read /proc/cpuinfo"] if system == "Linux" else []

    if name == "gpu":

        graphics = {
            "Darwin": ["system_profiler SPDisplaysDataType -json"],
            "Linux": ["lspci -mm"],
            "Windows": ["powershell Get-CimInstance Win32_VideoController"],
        }.get(system, [])

        return graphics + [
            " ".join(NVIDIA_QUERY),
            "nvidia-smi",
            "import torch",
        ]

    if name == "display":

        return {
            "Darwin": ["system_profiler SPDisplaysDataType -json"],
            "Linux": ["xrandr --query"],
        }.get(system, [])

    if name == CAMERA:

        return ["open camera devices 0 to 9 (switches them on)"]

    if name == "development_tools":

        return [
            " ".join([tool] + VERSION_ARGUMENTS.get(tool, ["--version"]))
            for tool in DEVELOPMENT_TOOLS
        ]

    if name == "opencv":

        return ["import cv2"]

    if name == "pytorch":

        return ["import torch"]

    if name == INFERENCE:

        return [
            "import ultralytics (with its internet check switched off)",
            "import torch",
            "run a small YOLO model on this computer's processor and graphics card",
        ]

    return []


def _get(section, *keys, default=None):
    """Read section[key][key]... and give default when any step is missing (a section that failed has none)."""

    for key in keys:

        if not isinstance(section, dict) or key not in section:

            return default

        section = section[key]

    return default if section is None else section


def _value(results, name):
    """What section `name` read, or None when it did not read anything."""

    section = _get(results, "sections", name)

    if isinstance(section, dict) and section.get("status") == "ok":

        return section.get("value")

    return None


def _text(value, unit=""):

    return "unknown" if value is None else f"{value}{unit}"


def _availability(value):

    if value is None:

        return "Unknown"

    return "Available" if value else "Unavailable"


def _package(info):

    if not isinstance(info, dict) or "installed" not in info:

        return "Unknown"

    if not info["installed"]:

        return "Not installed"

    if info.get("importable") is False:

        return "Installed, but it fails to import"

    return info.get("version", "Unknown")


class ComputerDiagnostics:
    """
    Main computer diagnostics class.

    Individual diagnostic areas are separated into
    independent classes/modules.
    """

    def __init__(self):

        self.system = SystemDiagnostics()

        self.gpu = GPUDiagnostics()

        self.storage_network = (
            StorageNetworkDiagnostics()
        )

        self.environment = (
            EnvironmentDiagnostics()
        )

        self.devices = (
            DeviceDiagnostics()
        )

        self.image = (
            ImageDiagnostics()
        )

        self.results = {}

    @staticmethod
    def _section(function):
        """
        Run one section and say how it went (see status.py). A section
        that fails becomes an "error" instead of losing the whole report.
        """

        started = time.perf_counter()

        def elapsed():

            return round(
                (time.perf_counter() - started) * 1000
            )

        try:

            value = function()

        except Unavailable as error:

            return status.missing(str(error), elapsed())

        except Exception as error:

            return status.failed(error, elapsed())

        return status.ok(value, elapsed())

    def _functions(
        self,
        include_private,
        include_raw,
        disk_paths=None
    ):
        """What runs for each section, by name."""

        return {

            "system":
                lambda: self.system.system_info(
                    include_private
                ),

            "cpu":
                self.system.cpu_info,

            "cpu_features":
                self.system.cpu_features,

            "memory":
                self.system.memory_info,

            "gpu":
                self.gpu.gpu_info,

            "storage":
                lambda: self.storage_network.storage_info(
                    include_internal=include_raw,
                    paths=disk_paths,
                    include_private=include_private,
                ),

            "network":
                lambda: self.storage_network.network_info(
                    include_private
                ),

            "battery":
                self.devices.battery_info,

            "sensors":
                self.devices.sensors_info,

            "display":
                self.devices.display_info,

            CAMERA:
                self.devices.camera_info,

            "python_packages":
                self.environment.python_packages,

            "development_tools":
                lambda: self.environment.development_tools(
                    include_private
                ),

            "filesystem":
                lambda: self.environment.filesystem_info(
                    include_private
                ),

            "environment":
                lambda: self.environment.environment_info(
                    include_private
                ),

            "opencv":
                lambda: self.image.opencv_info(
                    include_raw
                ),

            "pytorch":
                self.image.pytorch_info,

            BENCHMARK:
                self.image.benchmark,

            INFERENCE:
                self.image.inference_benchmark,
        }

    @staticmethod
    def _requested(sections):
        """The sections asked for, in report order (all of them when sections is None)."""

        if sections is None:

            return list(SECTION_NAMES)

        unknown = [
            name for name in sections
            if name not in SECTION_NAMES
        ]

        if unknown:

            raise ValueError(
                f"Unknown section(s): {', '.join(unknown)}. "
                f"Choose from: {', '.join(SECTION_NAMES)}"
            )

        return [
            name for name in SECTION_NAMES
            if name in sections
        ]

    @staticmethod
    def _why_not(
        name,
        include_benchmark,
        include_cameras,
        include_inference_benchmark=False
    ):
        """Why a requested section is not run, or None when it is."""

        if name == CAMERA and not include_cameras:

            return (
                "Looking for cameras switches them on, "
                "so it only happens when asked for"
            )

        if name == BENCHMARK and not include_benchmark:

            return "The speed test was not asked for"

        if name == INFERENCE and not include_inference_benchmark:

            return (
                "It loads the processor and graphics card for "
                "several seconds, so it only runs when asked for"
            )

        return None

    @staticmethod
    def _options(
        include_benchmark,
        include_cameras,
        include_private,
        include_raw,
        disk_paths,
        include_inference_benchmark
    ):
        """The options a report or plan was made with, as echoed in it. Paths show the home directory as ~."""

        return {
            "include_benchmark": include_benchmark,
            "include_cameras": include_cameras,
            "include_private": include_private,
            "include_raw": include_raw,
            "include_inference_benchmark": include_inference_benchmark,
            "disk_paths": [
                hide_home(str(path), include_private)
                for path in (disk_paths or [])
            ],
        }

    def plan(
        self,
        include_benchmark=True,
        include_cameras=False,
        include_private=False,
        include_raw=False,
        sections=None,
        disk_paths=None,
        include_inference_benchmark=False
    ):
        """
        What full_report() with these same options would do, without
        doing any of it: for each section what it is, whether it would
        run, and what it runs outside Python. Meant for asking the user
        before a report is read.
        """

        system = platform.system()

        requested = self._requested(sections)

        entries = []

        for section in SECTIONS:

            name = section["name"]

            if name not in requested:

                continue

            reason = self._why_not(
                name,
                include_benchmark,
                include_cameras,
                include_inference_benchmark
            )

            entry = {
                "name": name,
                "title": section["title"],
                "description": section["description"],
                "slow": section["slow"],
                "included": reason is None,
                # What it would run, also when it is switched off (the reason says
                # why it isn't running), so a person can see what turning it on does.
                "runs": planned_runs(name, system),
            }

            if reason is not None:

                entry["reason"] = reason

            entries.append(entry)

        return {

            "schema_version":
                SCHEMA_VERSION,

            "platform":
                system.lower(),

            "options":
                self._options(
                    include_benchmark,
                    include_cameras,
                    include_private,
                    include_raw,
                    disk_paths,
                    include_inference_benchmark
                ),

            "private_adds":
                PRIVATE_ADDS if include_private else [],

            "raw_adds":
                RAW_ADDS if include_raw else [],

            "sections":
                entries,
        }

    def full_report(
        self,
        include_benchmark=True,
        include_cameras=False,
        include_private=False,
        include_raw=False,
        sections=None,
        disk_paths=None,
        include_inference_benchmark=False
    ):
        """
        include_benchmark: time some image processing steps.

        include_cameras: look for cameras. Off by default because
        opening a camera switches it on and can prompt the user.

        include_private: include the host name, user name, home
        directory path and IP addresses. Off by default so a report can
        be shared. Proxy passwords and hardware (MAC) addresses are
        never included.

        include_raw: include long text most readers do not want (OpenCV's
        build information) and macOS's internal system volumes.

        sections: only these sections (names from SECTION_NAMES).
        Slow ones can be left for a second call.

        disk_paths: folders whose disk space is wanted (the folder that
        holds the model files); answered under storage.paths.

        include_inference_benchmark: time a small YOLO model on the
        processor and graphics card. Off by default: it loads them for
        several seconds and imports PyTorch and Ultralytics.

        Every requested section is in report["sections"] as
        {"status": "ok" | "missing" | "error" | "skipped", ...}
        (see status.py).
        """

        requested = self._requested(sections)

        functions = self._functions(
            include_private,
            include_raw,
            disk_paths
        )

        started = time.perf_counter()

        results = {}

        for name in requested:

            reason = self._why_not(
                name,
                include_benchmark,
                include_cameras,
                include_inference_benchmark
            )

            if reason is not None:

                results[name] = status.skipped(reason)

            else:

                results[name] = self._section(
                    functions[name]
                )

        report = {

            "schema_version":
                SCHEMA_VERSION,

            "timestamp":
                datetime.now().isoformat(),

            "platform":
                platform.system().lower(),

            "options":
                self._options(
                    include_benchmark,
                    include_cameras,
                    include_private,
                    include_raw,
                    disk_paths,
                    include_inference_benchmark
                ),

            "sections":
                results,

            "sections_with_errors": [

                name

                for name, result in results.items()

                if result["status"] == "error"
            ],

            "elapsed_ms":
                round(
                    (time.perf_counter() - started)
                    * 1000
                ),
        }

        self.results = report

        return report

    def save_json(
        self,
        filename="computer_diagnostics.json",
        **options
    ):
        """
        Read the computer now and save the report. options are those of
        full_report(). It always reads afresh: reusing the last report
        would save one made with different options.
        """

        self.full_report(**options)

        with open(
            filename,
            "w",
            encoding="utf-8"
        ) as file:

            json.dump(
                self.results,
                file,
                indent=4,
                default=str
            )

        return filename

    def summary(self):

        if not self.results:

            self.full_report(
                include_benchmark=False
            )

        system = _value(self.results, "system")

        cpu = _value(self.results, "cpu")

        gpu = _value(self.results, "gpu")

        ram = _get(
            _value(self.results, "memory"),
            "ram",
            default={}
        )

        lines = [

            "=" * 60,

            "COMPUTER DIAGNOSTICS",

            "=" * 60,

            f"OS: "
            f"{_text(_get(system, 'os'))} "
            f"{_get(system, 'os_release', default='')}".rstrip(),

            f"Architecture: "
            f"{_text(_get(system, 'architecture'))}",

            f"CPU: "
            f"{_text(_get(cpu, 'model') or _get(system, 'processor'))}",

            f"Cores: "
            f"{_text(_get(cpu, 'physical_cores'))} physical / "
            f"{_text(_get(cpu, 'logical_cores'))} logical",

            f"RAM: "
            f"{_text(ram.get('total_gb'), ' GB')} total / "
            f"{_text(ram.get('available_gb'), ' GB')} available",

            f"RAM usage: "
            f"{_text(ram.get('usage_percent'), '%')}",

            f"GPU: "
            + (
                ", ".join(
                    gpu_entry["name"]
                    for gpu_entry in _get(gpu, "gpus", default=[])
                )
                or "unknown"
            ),

            f"CUDA: "
            + _availability(
                _get(gpu, "cuda", "available")
            ),

            f"MPS: "
            + _availability(
                _get(gpu, "mps", "available")
            ),

            f"OpenCV: "
            + _package(
                _value(self.results, "opencv")
            ),

            f"PyTorch: "
            + _package(
                _value(self.results, "pytorch")
            ),
        ]

        sections = self.results.get("sections", {})

        missing = [
            name
            for name, result in sections.items()
            if result.get("status") == "missing"
        ]

        if missing:

            lines.append(
                "Not available here: "
                + ", ".join(missing)
            )

        failed = self.results.get(
            "sections_with_errors"
        )

        if failed:

            lines.append(
                "Sections with errors: "
                + ", ".join(failed)
            )

        lines.append("=" * 60)

        return "\n".join(lines)
