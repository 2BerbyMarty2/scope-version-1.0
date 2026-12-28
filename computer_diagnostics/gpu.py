import json
import platform
import re

from .commands import run
from .macos import display_entries
from .optional_import import try_import
from .status import Unavailable

NVIDIA_QUERY = [
    "nvidia-smi",
    "--query-gpu=name,memory.total,driver_version",
    "--format=csv,noheader,nounits",
]

WINDOWS_QUERY = [
    "powershell",
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    (
        "Get-CimInstance Win32_VideoController"
        " | Select-Object Name,DriverVersion"
        " | ConvertTo-Json -Compress"
    ),
]


def vendor_of(text):
    """apple, nvidia, amd or intel from a card or vendor name, or None."""

    name = (text or "").lower()

    if "nvidia" in name or any(
        word in name
        for word in ("geforce", "quadro", "tesla")
    ):

        return "nvidia"

    if "apple" in name:

        return "apple"

    if any(
        word in name
        for word in ("amd", "radeon", "ati technologies")
    ):

        return "amd"

    if "intel" in name:

        return "intel"

    return None


def metal_name(value):
    """'spdisplays_metal4' -> 'Metal 4'."""

    if not value:

        return None

    match = re.search(r"metal(\d+)", value.lower())

    return f"Metal {match.group(1)}" if match else "Metal"


def memory_gb(text):
    """'8 GB' or '1536 MB' -> gigabytes, or None."""

    match = re.match(
        r"\s*(\d+(?:\.\d+)?)\s*(GB|MB)",
        text or "",
        re.IGNORECASE
    )

    if not match:

        return None

    amount = float(match.group(1))

    if match.group(2).upper() == "MB":

        amount /= 1024

    return round(amount, 2)


def gpus_from_system_profiler(entries):
    """
    Graphics cards from system_profiler's entries. Only a fixed list of
    fields is read, so serial numbers and ids never reach the report.
    """

    gpus = []

    for entry in entries:

        name = entry.get("sppci_model") or entry.get("_name")

        if not name:

            continue

        vendor = (
            str(entry.get("spdisplays_vendor", ""))
            .replace("sppci_vendor_", "")
            .lower()
        )

        vendor = (
            vendor if vendor in ("apple", "nvidia", "amd", "intel")
            else vendor_of(vendor) or vendor_of(name)
        )

        gpu = {
            "name": name,
            "vendor": vendor,
            "source": "system_profiler",
        }

        cores = str(entry.get("sppci_cores", ""))

        if cores.isdigit():

            gpu["cores"] = int(cores)

        memory = (
            memory_gb(entry.get("spdisplays_vram"))
            or memory_gb(entry.get("spdisplays_vram_shared"))
        )

        if memory is not None:

            gpu["memory_gb"] = memory

        # Apple silicon uses the computer's own memory.
        gpu["shared_memory"] = vendor == "apple"

        metal = metal_name(
            entry.get("spdisplays_mtlgpufamilysupport")
        )

        if metal:

            gpu["metal"] = metal

        gpus.append(gpu)

    return gpus


def gpus_from_nvidia_smi(query_text, plain_text=""):
    """NVIDIA cards from `nvidia-smi --query-gpu=name,memory.total,driver_version`."""

    match = re.search(
        r"CUDA Version:\s*([\d.]+)",
        plain_text or ""
    )

    cuda_version = match.group(1) if match else None

    gpus = []

    for line in query_text.splitlines():

        parts = line.rsplit(",", 2)

        if len(parts) != 3:

            continue

        name, memory, driver = (part.strip() for part in parts)

        gpu = {
            "name": name,
            "vendor": "nvidia",
            "driver": driver,
            "source": "nvidia-smi",
        }

        try:

            gpu["memory_gb"] = round(float(memory) / 1024, 2)

        except ValueError:

            pass

        if cuda_version:

            # The newest CUDA the driver supports, not the one PyTorch was built for.
            gpu["cuda_driver_version"] = cuda_version

        gpus.append(gpu)

    return gpus


def gpus_from_lspci(text):
    """Graphics cards from `lspci -mm` (names only: lspci does not know the memory)."""

    gpus = []

    for line in text.splitlines():

        match = re.match(
            r'^\S+\s+"([^"]*)"\s+"([^"]*)"\s+"([^"]*)"',
            line
        )

        if not match:

            continue

        kind, vendor_name, device = match.groups()

        if not any(
            word in kind
            for word in ("VGA", "3D controller", "Display controller")
        ):

            continue

        gpus.append({
            "name": f"{vendor_name} {device}".strip(),
            "vendor": vendor_of(vendor_name),
            "source": "lspci",
        })

    return gpus


def gpus_from_cim(text):
    """Graphics cards from Windows' Win32_VideoController, as JSON (one object, or a list)."""

    try:

        data = json.loads(text)

    except ValueError:

        return []

    if isinstance(data, dict):

        data = [data]

    gpus = []

    for entry in data:

        name = entry.get("Name") if isinstance(entry, dict) else None

        if not name:

            continue

        gpu = {
            "name": name,
            "vendor": vendor_of(name),
            "source": "windows",
        }

        if entry.get("DriverVersion"):

            gpu["driver"] = entry["DriverVersion"]

        gpus.append(gpu)

    return gpus


class GPUDiagnostics:
    """GPU, CUDA, MPS, Metal and OpenCL diagnostics."""

    def system_gpus(self, warnings):
        """
        The graphics cards the operating system knows about, found with
        the system's own tools (not through PyTorch, which only sees
        CUDA cards). A tool that is not there is normal; one that fails
        is added to warnings.
        """

        system = platform.system()

        gpus = []

        if system == "Darwin":

            try:

                gpus += gpus_from_system_profiler(
                    display_entries()
                )

            except Unavailable as error:

                warnings.append(str(error))

        elif system == "Linux":

            answer = run(["lspci", "-mm"], timeout=10)

            if answer.ok:

                gpus += gpus_from_lspci(answer.stdout)

        elif system == "Windows":

            answer = run(WINDOWS_QUERY, timeout=20)

            if answer.ok:

                gpus += gpus_from_cim(answer.stdout)

            else:

                warnings.append(f"PowerShell {answer.error}")

        nvidia = run(NVIDIA_QUERY, timeout=10)

        if nvidia.ok and nvidia.text:

            found = gpus_from_nvidia_smi(
                nvidia.stdout,
                run(["nvidia-smi"], timeout=10).stdout
            )

            # nvidia-smi knows more about a card than lspci or Windows does.
            gpus = [
                gpu for gpu in gpus
                if gpu.get("vendor") != "nvidia"
            ] + found

        elif nvidia.error not in (None, "not found"):

            warnings.append(f"nvidia-smi {nvidia.error}")

        return gpus

    def gpu_info(self):
        result = {
            "gpus": [],

            "cuda": {
                "available": False,
                "version": None,
                "devices": [],
            },

            "mps": {
                "available": False,
            },

            "metal": {
                "available": False,
                "version": None,
            },

            "opencl": {
                "available": False,
            },
        }

        warnings = []

        # -----------------------------------------
        # The system's own list of cards
        # -----------------------------------------

        result["gpus"] = self.system_gpus(warnings)

        # -----------------------------------------
        # PyTorch
        # -----------------------------------------

        torch, problem = try_import("torch")

        if problem:

            result["pytorch"] = problem

        else:

            result["pytorch"] = {
                "installed": True,
                "version": torch.__version__,
            }

            try:

                result["cuda"]["available"] = (
                    torch.cuda.is_available()
                )

                # The CUDA version this PyTorch was built for.
                result["cuda"]["version"] = (
                    torch.version.cuda
                )

                if hasattr(
                    torch.backends,
                    "mps"
                ):
                    result["mps"] = {
                        "available":
                            torch.backends.mps.is_available(),

                        "built":
                            torch.backends.mps.is_built(),
                    }

                if torch.cuda.is_available():

                    for index in range(
                        torch.cuda.device_count()
                    ):

                        properties = (
                            torch.cuda.get_device_properties(
                                index
                            )
                        )

                        result["cuda"]["devices"].append({

                            "index": index,

                            "name":
                                properties.name,

                            "memory_gb":
                                round(
                                    properties.total_memory
                                    / (1024 ** 3),
                                    3
                                ),

                            "compute_capability":
                                f"{properties.major}."
                                f"{properties.minor}",
                        })

            except Exception as error:

                # Keep what was read before the failure.
                result["pytorch"]["error"] = (
                    f"{type(error).__name__}: {error}"
                )

        # -----------------------------------------
        # Apple Metal
        # -----------------------------------------

        if platform.system() == "Darwin":

            versions = [
                gpu["metal"]
                for gpu in result["gpus"]
                if gpu.get("metal")
            ]

            if versions:

                result["metal"] = {
                    "available": True,
                    "version": versions[0],
                }

            elif result["gpus"]:

                result["metal"]["available"] = False

            else:

                # system_profiler gave nothing, so it is not known.
                result["metal"]["available"] = None

        # -----------------------------------------
        # OpenCL
        # -----------------------------------------

        try:

            import pyopencl

            platforms = pyopencl.get_platforms()

            result["opencl"] = {

                "available": True,

                "platforms": [
                    p.name
                    for p in platforms
                ],
            }

        except Exception:
            pass

        if warnings:

            result["warnings"] = warnings

        return result
