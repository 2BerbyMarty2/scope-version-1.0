import importlib.metadata
import importlib.util
import os
import shutil

from .commands import run
from .privacy import hide_credentials, hide_home

# Looked for on the PATH, in this order.
DEVELOPMENT_TOOLS = (
    "git",
    "gcc",
    "clang",
    "cmake",
    "make",
    "node",
    "npm",
    "java",
    "go",
    "rustc",
    "docker",
)

# The arguments that print a tool's version, where it is not --version.
VERSION_ARGUMENTS = {
    "go": ["version"],  # "go --version" is not valid
    "java": ["-version"],  # prints to stderr, and works on Java 8
}


class EnvironmentDiagnostics:
    """Python packages, tools, environment and permissions."""

    @staticmethod
    def package_info(
        package,
        distributions=None
    ):
        """
        Say whether a package is installed and which version, without
        importing it. Importing runs the package's own code, which is
        slow for torch or tensorflow and fails outright for a broken
        install, and a diagnostics report should survive that.

        distributions maps module names to pip names (cv2 -> opencv-python);
        it is read once by python_packages and passed in for every package.
        """

        try:

            spec = importlib.util.find_spec(package)

        except (ImportError, ValueError):

            spec = None

        if spec is None:

            return {
                "installed": False,
                "version": None,
                "location": None,
            }

        if distributions is None:

            distributions = (
                importlib.metadata.packages_distributions()
            )

        distribution = None

        version = "unknown"

        for name in distributions.get(package, []):

            try:

                version = importlib.metadata.version(name)

                distribution = name

                break

            except importlib.metadata.PackageNotFoundError:

                continue

        return {
            "installed": True,

            "distribution":
                distribution,

            "version":
                version,

            "location":
                hide_home(spec.origin),
        }

    def python_packages(self):

        packages = [
            "numpy",
            "scipy",
            "cv2",
            "PIL",
            "pandas",
            "sklearn",

            "torch",
            "torchvision",
            "ultralytics",

            "tensorflow",
            "keras",

            "matplotlib",

            "psutil",
            "cpuinfo",
            "pynvml",
            "pyopencl",
        ]

        distributions = (
            importlib.metadata.packages_distributions()
        )

        return {
            package:
                self.package_info(
                    package,
                    distributions
                )
            for package in packages
        }

    @staticmethod
    def command_version(tool):
        """
        The first line a tool prints for its version, or None when it does
        not say. Error text is never taken for a version.
        """

        answer = run(
            [tool] + VERSION_ARGUMENTS.get(tool, ["--version"]),
            timeout=5
        )

        if not answer.ok:

            return None

        # java writes its version to stderr, even when it works.
        text = answer.text or answer.stderr.strip()

        return text.splitlines()[0] if text else None

    def development_tools(self, include_private=False):

        tools = DEVELOPMENT_TOOLS

        result = {}

        for tool in tools:

            path = shutil.which(tool)

            result[tool] = {

                "installed":
                    path is not None,

                "path":
                    hide_home(
                        path,
                        include_private
                    ),

                "version":
                    self.command_version(tool)
                    if path
                    else None,
            }

        return result

    def filesystem_info(self, include_private=False):

        paths = {
            "current_directory": os.getcwd(),
            "home": os.path.expanduser("~"),
            "root": os.path.abspath(os.sep),
        }

        result = {}

        for name, path in paths.items():

            result[name] = {

                "path":
                    hide_home(
                        path,
                        include_private
                    ),

                "exists":
                    os.path.exists(path),

                "readable":
                    os.access(
                        path,
                        os.R_OK
                    ),

                "writable":
                    os.access(
                        path,
                        os.W_OK
                    ),

                "executable":
                    os.access(
                        path,
                        os.X_OK
                    ),
            }

        return result

    @staticmethod
    def proxy(*names):
        """A proxy setting, from the first of these variables that is set. The user name and password are never included."""

        for name in names:

            value = os.environ.get(name)

            if value:

                return hide_credentials(value)

        return None

    def environment_info(self, include_private=False):

        result = {

            "shell":
                os.environ.get("SHELL"),

            "path":
                hide_home(
                    os.environ.get("PATH"),
                    include_private
                ),

            "virtual_environment":
                hide_home(
                    os.environ.get("VIRTUAL_ENV"),
                    include_private
                ),

            "conda_environment":
                os.environ.get(
                    "CONDA_DEFAULT_ENV"
                ),

            # Lower case is the usual spelling on Linux and macOS.
            "http_proxy":
                self.proxy(
                    "HTTP_PROXY",
                    "http_proxy"
                ),

            "https_proxy":
                self.proxy(
                    "HTTPS_PROXY",
                    "https_proxy"
                ),

            "no_proxy":
                self.proxy(
                    "NO_PROXY",
                    "no_proxy"
                ),
        }

        if include_private:

            result["home"] = os.environ.get("HOME")

            result["user"] = (
                os.environ.get("USER")
                or os.environ.get("USERNAME")
            )

        return result
