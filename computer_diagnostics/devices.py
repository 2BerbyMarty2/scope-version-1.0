import platform
import re

from .commands import run
from .macos import display_entries
from .optional_import import try_import
from .status import Unavailable

try:
    import psutil
except ImportError:
    psutil = None


def displays_from_system_profiler(entries):
    """
    The displays from system_profiler's entries. Only a fixed list of
    fields is read: the raw entries carry each display's serial number
    and product id, which must not reach the report.
    """

    displays = []

    for entry in entries:

        for item in entry.get("spdisplays_ndrvs", []):

            display = {
                "name": item.get("_name"),
                "resolution": None,
                "native_resolution": None,
                "refresh_hz": None,
                "main": item.get("spdisplays_main") == "spdisplays_yes",
                "built_in": (
                    item.get("spdisplays_connection_type")
                    == "spdisplays_internal"
                ),
                "retina": "retina" in str(
                    item.get("spdisplays_pixelresolution", "")
                ).lower(),
            }

            size = re.search(
                r"(\d+)\s*x\s*(\d+)",
                str(item.get("_spdisplays_resolution", ""))
            )

            if size:

                display["resolution"] = (
                    f"{size.group(1)} x {size.group(2)}"
                )

            rate = re.search(
                r"@\s*([\d.]+)\s*Hz",
                str(item.get("_spdisplays_resolution", ""))
            )

            if rate:

                display["refresh_hz"] = float(rate.group(1))

            native = re.search(
                r"(\d+)\s*x\s*(\d+)",
                str(item.get("_spdisplays_pixels", ""))
            )

            if native:

                display["native_resolution"] = (
                    f"{native.group(1)} x {native.group(2)}"
                )

            displays.append(display)

    return displays


def parse_xrandr(text):
    """The connected displays from `xrandr --query`."""

    displays = []

    current = None

    for line in text.splitlines():

        header = re.match(
            r"^(\S+) connected(?P<primary> primary)?"
            r"(?: (?P<w>\d+)x(?P<h>\d+)\+\d+\+\d+)?",
            line
        )

        if header:

            current = {
                "name": header.group(1),
                "resolution": (
                    f"{header.group('w')} x {header.group('h')}"
                    if header.group("w")
                    else None
                ),
                "refresh_hz": None,
                "main": bool(header.group("primary")),
            }

            displays.append(current)

            continue

        if line and not line[0].isspace():

            current = None  # the next output, or "disconnected"

            continue

        if current is not None and current["refresh_hz"] is None:

            active = re.search(r"([\d.]+)\*", line)

            if active:

                current["refresh_hz"] = float(active.group(1))

    return displays


class DeviceDiagnostics:
    """Battery, temperature, fan, display and camera diagnostics."""

    def battery_info(self):

        if not psutil:

            raise Unavailable("psutil is not installed")

        battery = psutil.sensors_battery()

        if battery is None:

            return {
                "present": False
            }

        return {

            "present": True,

            "percentage":
                battery.percent,

            "charging":
                battery.power_plugged,

            "seconds_remaining":
                (
                    None
                    if battery.secsleft < 0
                    else battery.secsleft
                ),
        }

    def sensors_info(self):
        """
        Temperatures and fans. "supported" says whether this operating
        system offers them at all (macOS and Windows do not, through
        psutil), so an empty list can be told from a missing feature.
        """

        if not psutil:

            raise Unavailable("psutil is not installed")

        supported = {
            "temperatures": hasattr(
                psutil,
                "sensors_temperatures"
            ),
            "fans": hasattr(
                psutil,
                "sensors_fans"
            ),
        }

        result = {

            "temperatures": {},

            "fans": {},

            "supported": supported,
        }

        errors = {}

        if supported["temperatures"]:

            try:

                temperatures = (
                    psutil.sensors_temperatures()
                )

                for name, entries in temperatures.items():

                    result["temperatures"][name] = [

                        {

                            "label":
                                sensor.label,

                            "current_c":
                                sensor.current,

                            "high_c":
                                sensor.high,

                            "critical_c":
                                sensor.critical,
                        }

                        for sensor in entries
                    ]

            except Exception as error:

                errors["temperatures"] = str(error)

        if supported["fans"]:

            try:

                fans = psutil.sensors_fans()

                for name, entries in fans.items():

                    result["fans"][name] = [

                        {

                            "label":
                                sensor.label,

                            "rpm":
                                sensor.current,
                        }

                        for sensor in entries
                    ]

            except Exception as error:

                errors["fans"] = str(error)

        if errors:

            result["errors"] = errors

        return result

    def display_info(self):
        """The connected displays: name, size, refresh rate and whether it is the main one."""

        system = platform.system()

        if system == "Darwin":

            return {
                "displays": displays_from_system_profiler(
                    display_entries()
                )
            }

        if system == "Linux":

            answer = run(["xrandr", "--query"])

            if not answer.ok:

                reason = answer.error

                lines = answer.stderr.strip().splitlines()

                if lines:

                    reason = f"{reason}: {lines[0]}"

                raise Unavailable(f"xrandr {reason}")

            return {
                "displays": parse_xrandr(answer.stdout)
            }

        raise Unavailable(
            "Display details are only read on macOS and Linux"
        )

    @staticmethod
    def positive(value, digits=None):
        """A camera property, or None when the camera reported nothing (0)."""

        if not value or value <= 0:

            return None

        return round(value, digits) if digits else int(value)

    def camera_info(self, max_devices=10):
        """
        Look for cameras by opening each device number in turn.

        Opening a camera switches it on (its light comes on) and can
        make the system ask the user for permission, so the full report
        only calls this when asked to.
        """

        cv2, problem = try_import("cv2")

        if problem:

            raise Unavailable(
                problem.get(
                    "error",
                    "OpenCV is not installed"
                )
            )

        cameras = []

        errors = []

        for index in range(max_devices):

            capture = None

            try:

                capture = cv2.VideoCapture(index)

                if capture.isOpened():

                    cameras.append({

                        "index":
                            index,

                        "width":
                            self.positive(
                                capture.get(
                                    cv2.CAP_PROP_FRAME_WIDTH
                                )
                            ),

                        "height":
                            self.positive(
                                capture.get(
                                    cv2.CAP_PROP_FRAME_HEIGHT
                                )
                            ),

                        "fps":
                            self.positive(
                                capture.get(
                                    cv2.CAP_PROP_FPS
                                ),
                                digits=2
                            ),
                    })

            except Exception as error:

                errors.append({
                    "index": index,
                    "error": f"{type(error).__name__}: {error}",
                })

            finally:

                # Always let go of the device, even when reading it failed.
                if capture is not None:

                    capture.release()

        result = {

            "count":
                len(cameras),

            "cameras":
                cameras,
        }

        if errors:

            result["errors"] = errors

        return result
