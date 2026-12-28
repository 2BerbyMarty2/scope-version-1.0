import os
import platform
import re
import socket

from .privacy import hide_home
from .status import Unavailable

try:
    import psutil
except ImportError:
    psutil = None

# macOS mounts a lot of system volumes that mean nothing to a user: boot
# helpers, simulator runtimes, cryptex images. They are left out unless asked for.
INTERNAL_MOUNT_PREFIXES = (
    "/System/Volumes/xarts",
    "/System/Volumes/iSCPreboot",
    "/System/Volumes/Hardware",
    "/System/Volumes/Update/SFR",
    "/private/var/run/com.apple.",
    "/Library/Developer/CoreSimulator",
)


def apfs_container(device):
    """
    On macOS the container an APFS volume belongs to (disk3s5 -> /dev/disk3),
    or None. Every volume of a container shares its space.
    """

    container = re.match(r"^(/dev/disk\d+)s\d+", device)

    if platform.system() == "Darwin" and container:

        return container.group(1)

    return None


def storage_group(device):
    """
    What to group mounts by, so one disk is one entry. The volumes of a
    macOS APFS container group by the container. Other real devices group
    by device (a bind mount or subvolume is the same disk). A virtual one
    (tmpfs, overlay) is never grouped: mounts of the same name can be
    different sizes.
    """

    return apfs_container(device) or (
        device if device.startswith("/dev/") else None
    )


def whole_disk_usage(total_gb, free_gb):
    """
    (used_gb, usage_percent) for a disk whose volumes share their space.
    A macOS volume reports only the bytes of its own contents as "used"
    (the system volume, 12 GB, on a disk that is 94% full), but the free
    space it reports is the whole container's. So used is what is not free.
    """

    used = round(total_gb - free_gb, 3)

    return used, round(used / total_gb * 100, 1) if total_gb else None


class StorageNetworkDiagnostics:
    """Storage and network diagnostics."""

    @staticmethod
    def bytes_to_gb(value):
        return round(
            value / (1024 ** 3),
            3
        )

    @staticmethod
    def bytes_to_mb(value):
        return round(
            value / (1024 ** 2),
            3
        )

    def disk_of(self, path, include_private=False):
        """
        Space on the disk that holds this folder (or, when it does not
        exist yet, the nearest folder above it that does). The path is
        shown with the home directory as ~ unless include_private.
        """

        if not psutil:

            raise Unavailable("psutil is not installed")

        target = os.path.abspath(os.path.expanduser(str(path)))

        probe = target

        while not os.path.exists(probe) and os.path.dirname(probe) != probe:

            probe = os.path.dirname(probe)

        usage = psutil.disk_usage(probe)

        total_gb = self.bytes_to_gb(usage.total)

        free_gb = self.bytes_to_gb(usage.free)

        used_gb = self.bytes_to_gb(usage.used)

        percent = usage.percent

        if platform.system() == "Darwin":

            used_gb, percent = whole_disk_usage(total_gb, free_gb)

        return {

            "path":
                hide_home(
                    target,
                    include_private
                ),

            "total_gb":
                total_gb,

            "used_gb":
                used_gb,

            "free_gb":
                free_gb,

            "usage_percent":
                percent,
        }

    def storage_info(
        self,
        include_internal=False,
        paths=None,
        include_private=False
    ):
        """
        The disks, each once: total, used and free space, and every place
        it is mounted. include_internal also lists macOS's system volumes.

        paths are folders whose disk is wanted (the folder that holds the
        model files, for example): each is answered under "paths", with
        the disk's space, or with why it could not be read.
        """

        if not psutil:

            raise Unavailable("psutil is not installed")

        result = {
            "partitions": [],
            "io": {},
        }

        try:

            groups = {}

            for partition in psutil.disk_partitions(
                all=False
            ):

                if not include_internal and any(
                    partition.mountpoint.startswith(prefix)
                    for prefix in INTERNAL_MOUNT_PREFIXES
                ):

                    continue

                try:

                    usage = psutil.disk_usage(
                        partition.mountpoint
                    )

                except (PermissionError, OSError):

                    continue

                key = (
                    storage_group(partition.device)
                    or (partition.device, partition.mountpoint)
                )

                if key not in groups:

                    groups[key] = {

                        "device":
                            partition.device,

                        "mountpoint":
                            partition.mountpoint,

                        "mountpoints": [],

                        "filesystem":
                            partition.fstype,

                        "total_gb":
                            self.bytes_to_gb(
                                usage.total
                            ),

                        "used_gb":
                            self.bytes_to_gb(
                                usage.used
                            ),

                        "free_gb":
                            self.bytes_to_gb(
                                usage.free
                            ),

                        "usage_percent":
                            usage.percent,
                    }

                entry = groups[key]

                entry["mountpoints"].append(
                    partition.mountpoint
                )

                # Report the disk under its root if it has one, otherwise its shortest path.
                if partition.mountpoint == "/" or (
                    entry["mountpoint"] != "/"
                    and len(partition.mountpoint)
                    < len(entry["mountpoint"])
                ):

                    entry["mountpoint"] = partition.mountpoint

            for key, entry in groups.items():

                if apfs_container(entry["device"]):

                    (
                        entry["used_gb"],
                        entry["usage_percent"],
                    ) = whole_disk_usage(
                        entry["total_gb"],
                        entry["free_gb"]
                    )

            result["partitions"] = list(groups.values())

            if paths:

                result["paths"] = []

                for path in paths:

                    try:

                        result["paths"].append(
                            self.disk_of(
                                path,
                                include_private
                            )
                        )

                    except Exception as error:

                        result["paths"].append({
                            "path": hide_home(
                                str(path),
                                include_private
                            ),
                            "error": f"{type(error).__name__}: {error}",
                        })

            io = psutil.disk_io_counters(
                perdisk=True
            )

            if io:

                for name, stats in io.items():

                    result["io"][name] = {

                        "read_mb":
                            self.bytes_to_mb(
                                stats.read_bytes
                            ),

                        "write_mb":
                            self.bytes_to_mb(
                                stats.write_bytes
                            ),

                        "read_operations":
                            stats.read_count,

                        "write_operations":
                            stats.write_count,
                    }

        except Exception as error:

            result["error"] = str(error)

        return result

    @staticmethod
    def family_name(family):
        """AF_INET, AF_INET6, ... instead of a number that differs between systems."""

        return getattr(
            family,
            "name",
            str(family)
        )

    def network_info(self, include_private=False):
        """
        Interfaces, whether they are up, their speed and which kinds of
        address they have. The host name and the addresses themselves
        are only included with include_private. Hardware (MAC)
        addresses are never included: they identify the machine and no
        check here needs them.
        """

        result = {

            "interfaces": {},

            "traffic": {},
        }

        if include_private:

            result["hostname"] = socket.gethostname()

        if not psutil:

            raise Unavailable("psutil is not installed")

        try:

            addresses = psutil.net_if_addrs()
            stats = psutil.net_if_stats()

            for interface, address_list in addresses.items():

                entry = {

                    "status":
                        stats[interface].isup
                        if interface in stats
                        else None,

                    "speed_mbps":
                        stats[interface].speed
                        if interface in stats
                        else None,

                    "address_families": [],
                }

                if include_private:

                    entry["addresses"] = []

                for address in address_list:

                    if address.family == psutil.AF_LINK:

                        continue

                    name = self.family_name(
                        address.family
                    )

                    if name not in entry["address_families"]:

                        entry["address_families"].append(name)

                    if include_private:

                        entry["addresses"].append({

                            "family":
                                name,

                            "address":
                                address.address,

                            "netmask":
                                address.netmask,

                            "broadcast":
                                address.broadcast,
                        })

                result["interfaces"][interface] = entry

            counters = psutil.net_io_counters(
                pernic=True
            )

            for interface, counter in counters.items():

                result["traffic"][interface] = {

                    "bytes_sent":
                        counter.bytes_sent,

                    "bytes_received":
                        counter.bytes_recv,

                    "packets_sent":
                        counter.packets_sent,

                    "packets_received":
                        counter.packets_recv,

                    "errors_in":
                        counter.errin,

                    "errors_out":
                        counter.errout,

                    "drops_in":
                        counter.dropin,

                    "drops_out":
                        counter.dropout,
                }

        except Exception as error:

            result["error"] = str(error)

        return result
