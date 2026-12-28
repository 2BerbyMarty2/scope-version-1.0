import os
import platform
import socket
import sys
import time
from datetime import datetime

from .commands import run
from .privacy import hide_home
from .status import Unavailable

try:
    import psutil
except ImportError:
    psutil = None


# What platform.processor() says when it knows nothing useful (it says "arm" on Apple silicon).
_GENERIC_PROCESSOR_NAMES = {"", "arm", "arm64", "aarch64", "i386", "i686", "x86", "x86_64", "amd64"}


def parse_cpuinfo_flags(text):
    """
    The CPU feature words from the text of /proc/cpuinfo: the "flags"
    line on x86 and the "Features" line on ARM. Whole words, so "avx512f"
    is not mistaken for "avx" or "avx2".
    """

    flags = set()

    for line in text.splitlines():

        name, separator, value = line.partition(":")

        if separator and name.strip().lower() in ("flags", "features"):

            flags.update(value.lower().split())

    return flags


class SystemDiagnostics:
    """OS, CPU, RAM, and Python diagnostics."""

    @staticmethod
    def bytes_to_gb(value):
        return round(value / (1024 ** 3), 3) if value is not None else None

    @staticmethod
    def bytes_to_mb(value):
        return round(value / (1024 ** 2), 3) if value is not None else None

    @staticmethod
    def os_name():
        """"macOS 26.4.1", "Windows 11", "Ubuntu 24.04.1 LTS": what a person calls the operating system."""

        system = platform.system()

        if system == "Darwin":

            version = platform.mac_ver()[0]

            return f"macOS {version}" if version else "macOS"

        if system == "Windows":

            return f"Windows {platform.release()}".strip()

        if system == "Linux":

            try:

                with open(
                    "/etc/os-release",
                    "r",
                    encoding="utf-8"
                ) as file:

                    for line in file:

                        name, _, value = line.partition("=")

                        if name == "PRETTY_NAME" and value.strip():

                            return value.strip().strip('"')

            except OSError:

                pass

            return f"Linux {platform.release()}".strip()

        return system or None

    def system_info(self, include_private=False):
        """
        The host name and user name are only included with
        include_private; paths show the home directory as ~ unless
        include_private is set.
        """

        boot_time = None

        if psutil:
            try:
                boot_time = datetime.fromtimestamp(
                    psutil.boot_time()
                ).isoformat()
            except Exception:
                pass

        result = {
            "os": platform.system(),
            "os_name": self.os_name(),
            "os_release": platform.release(),
            "os_version": platform.version(),
            "architecture": platform.machine(),
            "processor": (
                self.cpu_model()
                or platform.processor()
                or None
            ),
            "platform": platform.platform(),

            "python_version": platform.python_version(),
            "python_implementation": platform.python_implementation(),
            "python_executable": hide_home(
                sys.executable,
                include_private
            ),

            "current_directory": hide_home(
                os.getcwd(),
                include_private
            ),
            "boot_time": boot_time,
            "timezone": time.tzname,
        }

        if include_private:

            result["hostname"] = socket.gethostname()

            result["user"] = (
                os.environ.get("USER")
                or os.environ.get("USERNAME")
            )

        return result

    def cpu_model(self):
        """
        The processor's own name ("Apple M3", "Intel(R) Core(TM) i7-..."),
        or None when this system does not say. platform.processor() is
        just "arm" on Apple silicon, so ask the system.
        """

        system = platform.system()

        if system == "Darwin":

            answer = run(
                [
                    "sysctl",
                    "-n",
                    "machdep.cpu.brand_string",
                ],
                timeout=5
            )

            if answer.ok and answer.text:

                return answer.text

        elif system == "Linux":

            try:

                with open(
                    "/proc/cpuinfo",
                    "r",
                    encoding="utf-8"
                ) as file:

                    for line in file:

                        name, _, value = line.partition(":")

                        if name.strip().lower() == "model name":

                            return value.strip() or None

            except OSError:

                pass

        model = platform.processor().strip()

        if model.lower() in _GENERIC_PROCESSOR_NAMES:

            return None

        return model

    def cpu_info(self, sample_seconds=0.5):
        """
        Model, cores, load and speed. Usage is measured once, over
        sample_seconds, so the overall figure is the mean of the
        per-core ones. A part that can't be read is None and its reason
        is under "errors"; the others are still returned.
        """

        result = {
            "model": self.cpu_model(),
            "architecture": platform.machine(),
            "physical_cores": None,
            "logical_cores": os.cpu_count(),
            "usage_percent": None,
            "per_core_usage": None,
            "frequency": None,
            "load_average": None,
        }

        if not psutil:
            return result

        errors = {}

        try:

            result["physical_cores"] = psutil.cpu_count(logical=False)
            result["logical_cores"] = psutil.cpu_count(logical=True)

        except Exception as error:

            errors["cores"] = str(error)

        try:

            per_core = psutil.cpu_percent(
                interval=sample_seconds,
                percpu=True
            )

            result["per_core_usage"] = per_core

            if per_core:

                result["usage_percent"] = round(
                    sum(per_core) / len(per_core),
                    1
                )

        except Exception as error:

            errors["usage"] = str(error)

        try:

            frequency = psutil.cpu_freq()

            if frequency:
                result["frequency"] = {
                    "current_mhz": frequency.current,
                    "min_mhz": frequency.min,
                    "max_mhz": frequency.max,
                }

        except Exception as error:

            errors["frequency"] = str(error)

        try:

            result["load_average"] = list(os.getloadavg())

        except (AttributeError, OSError):

            pass  # Windows has no load average

        if errors:

            result["errors"] = errors

        return result

    def cpu_features(self):
        """
        Which SIMD instruction sets the CPU has. A value is True, False
        or None: None means "not known here" (no py-cpuinfo and no
        /proc/cpuinfo), which is not the same as False.
        """

        machine = platform.machine().lower()

        arm64 = machine in ("arm64", "aarch64")

        flags = set()

        source = None

        try:

            import cpuinfo

            flags = {
                str(flag).lower()
                for flag in cpuinfo.get_cpu_info().get("flags", [])
            }

            if flags:

                source = "py-cpuinfo"

        except Exception:

            pass  # not installed, or it could not read this CPU

        if not flags and platform.system() == "Linux":

            try:

                with open(
                    "/proc/cpuinfo",
                    "r",
                    encoding="utf-8"
                ) as file:

                    flags = parse_cpuinfo_flags(file.read())

                if flags:

                    source = "/proc/cpuinfo"

            except OSError:

                pass

        if arm64:

            # NEON is part of every 64-bit ARM CPU, and they have no x86 sets.
            simd = {
                "SSE": False,
                "SSE2": False,
                "SSE3": False,
                "AVX": False,
                "AVX2": False,
                "AVX512": False,
                "NEON": True,
            }

            source = source or "architecture"

        elif flags:

            simd = {
                "SSE": "sse" in flags,
                "SSE2": "sse2" in flags,
                "SSE3": (
                    "sse3" in flags
                    or "pni" in flags
                    or "ssse3" in flags
                ),
                "AVX": "avx" in flags,
                "AVX2": "avx2" in flags,
                "AVX512": any(
                    flag.startswith("avx512")
                    for flag in flags
                ),
                "NEON": (
                    "neon" in flags
                    or "asimd" in flags
                ),
            }

        else:

            simd = {
                name: None
                for name in (
                    "SSE", "SSE2", "SSE3", "AVX",
                    "AVX2", "AVX512", "NEON",
                )
            }

        return {
            "flags": sorted(flags),
            "flags_source": source,
            "simd": simd,
        }

    def memory_info(self):

        if not psutil:

            raise Unavailable("psutil is not installed")

        memory = psutil.virtual_memory()
        swap = psutil.swap_memory()

        return {
            "ram": {
                "total_bytes": memory.total,
                "total_gb": self.bytes_to_gb(
                    memory.total
                ),

                "available_bytes": memory.available,
                "available_gb": self.bytes_to_gb(
                    memory.available
                ),

                "used_bytes": memory.used,
                "used_gb": self.bytes_to_gb(
                    memory.used
                ),

                "free_bytes": memory.free,
                "free_gb": self.bytes_to_gb(
                    memory.free
                ),

                "usage_percent": memory.percent,
            },

            "swap": {
                "total_gb": self.bytes_to_gb(
                    swap.total
                ),

                "used_gb": self.bytes_to_gb(
                    swap.used
                ),

                "free_gb": self.bytes_to_gb(
                    swap.free
                ),

                "usage_percent": swap.percent,
            },
        }
