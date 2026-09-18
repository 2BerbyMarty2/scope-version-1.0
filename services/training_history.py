"""
Module: training_history.py
Description: Persists a lightweight log of past training runs (params,
outcome, metrics) to a flat JSON file, the same storage pattern used by
json_settings.py, so past runs can be compared instead of forgotten as soon
as the next run starts.
"""
import json
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / 'data'
HISTORY_FILE = DATA_DIR / 'training_history.json'

# Keep the log from growing unbounded across many training sessions.
MAX_RECORDS = 100

def list_runs():
    """
    Returns all logged training run records, newest first.

    Returns:
        list[dict]: Run records, or an empty list if none exist yet.
    """
    if not HISTORY_FILE.exists():
        return []
    try:
        with open(HISTORY_FILE, 'r') as f:
            return json.load(f)
    except Exception as e:
        print(f"Error loading training history: {e}")
        return []

def append_run(record):
    """
    Appends a new run record to the history log, most recent first.

    Args:
        record (dict): A training run summary (timestamp, model name,
                        dataset, params, status, metrics, output path, etc.).

    Returns:
        bool: True if saving was successful, False otherwise.
    """
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    runs = list_runs()
    runs.insert(0, record)
    runs = runs[:MAX_RECORDS]
    try:
        with open(HISTORY_FILE, 'w') as f:
            json.dump(runs, f, indent=4)
        return True
    except Exception as e:
        print(f"Error saving training history: {e}")
        return False
