"""
Module: native_dialog.py
Description: Opens native macOS folder/file-picker dialogs via AppleScript
(osascript). Only works because S.C.O.P.E. is a local app - the Flask server
and the browser viewing it run on the same machine, so a dialog opened by the
server process appears on the user's own screen.

AppleScript is used instead of tkinter because "choose folder"/"choose file"
run as a separate OS process (osascript) rather than an in-process GUI
toolkit, so there's no thread-affinity requirement - unlike tkinter/Cocoa,
which crashes the whole Python process if a dialog is created off the main
thread (which Flask's request-handling threads always are).
"""
import os
import subprocess

USER_CANCELED = -128


def _escape(path):
    return path.replace('\\', '\\\\').replace('"', '\\"')


def _run_osascript(script):
    """
    Runs an AppleScript snippet and returns its stdout, stripped.

    Returns:
        str or None: The script's output, or None if the user canceled.

    Raises:
        RuntimeError: If osascript failed for any other reason.
    """
    result = subprocess.run(
        ['osascript', '-e', script],
        capture_output=True, text=True,
    )
    if result.returncode != 0:
        if str(USER_CANCELED) in result.stderr:
            return None
        raise RuntimeError(result.stderr.strip() or 'osascript failed')
    return result.stdout.strip()


def pick_folder(initial_dir=None, title='Select Folder'):
    """
    Opens a native "choose a folder" dialog and blocks until the user picks
    one or cancels.

    Args:
        initial_dir (str, optional): Directory the dialog should open to.
        title (str): Dialog prompt text.

    Returns:
        str or None: The chosen absolute path, or None if canceled.
    """
    default_location = ''
    if initial_dir and os.path.isdir(initial_dir):
        default_location = f'default location (POSIX file "{_escape(initial_dir)}") '

    script = f'POSIX path of (choose folder {default_location}with prompt "{_escape(title)}")'
    return _run_osascript(script)


def pick_file(initial_dir=None, title='Select File'):
    """
    Opens a native "choose a file" dialog and blocks until the user picks
    one or cancels.

    Args:
        initial_dir (str, optional): Directory the dialog should open to.
        title (str): Dialog prompt text.

    Returns:
        str or None: The chosen absolute path, or None if canceled.
    """
    default_location = ''
    if initial_dir and os.path.isdir(initial_dir):
        default_location = f'default location (POSIX file "{_escape(initial_dir)}") '

    script = f'POSIX path of (choose file {default_location}with prompt "{_escape(title)}")'
    return _run_osascript(script)
