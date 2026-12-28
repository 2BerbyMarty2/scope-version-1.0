import importlib
import importlib.util


def try_import(name):
    """
    Import a package that may be missing or broken.

    Returns (module, None) when it imports.

    Otherwise returns (None, details), where details says whether the
    package is not installed, or is installed but fails to import. A
    broken install raises more than ImportError (a missing library
    raises OSError, for example), so any Exception is caught here.
    """

    try:

        if importlib.util.find_spec(name) is None:

            return None, {
                "installed": False
            }

    except (ImportError, ValueError):

        return None, {
            "installed": False
        }

    try:

        return importlib.import_module(name), None

    except Exception as error:

        return None, {
            "installed": True,
            "importable": False,
            "error": f"{type(error).__name__}: {error}",
        }
