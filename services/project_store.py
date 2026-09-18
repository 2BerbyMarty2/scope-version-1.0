"""
Module: project_store.py
Description: Persists the list of projects (each scoped to a task type, a
dataset folder, and a model) to a flat JSON file, the same storage pattern
used by json_settings.py and training_history.py. A "project" is now the
primary unit the app organizes around, replacing the single global dataset
configuration that used to live entirely in settings.json.
"""
import json
import secrets
from datetime import datetime
from pathlib import Path

from services import json_settings

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / 'data'
PROJECTS_FILE = DATA_DIR / 'projects.json'

TASK_TYPES = ('detection', 'segmentation', 'classification')

PROJECT_DEFAULTS = {
    "selected_dataset_folder": "",
    "export_location": "",
    "class_labels": ["object"],
    "image_size": 640,
    "export_format": "YOLO",
    "confidence_threshold": 0.5,
    "selected_video_path": "",
    "active_model_path": "",
}


def _load_raw():
    if not PROJECTS_FILE.exists():
        return None
    try:
        with open(PROJECTS_FILE, 'r') as f:
            return json.load(f)
    except Exception as e:
        print(f"Error loading projects: {e}")
        return []


def _save_raw(projects):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    try:
        with open(PROJECTS_FILE, 'w') as f:
            json.dump(projects, f, indent=4)
        return True
    except Exception as e:
        print(f"Error saving projects: {e}")
        return False


def _migrate_from_settings():
    """
    One-time migration: if a dataset folder was already configured through
    the old single-global-settings model, wrap it into a first project so
    existing users don't lose their setup. Mirrors the same-shaped migration
    json_settings.load_settings() already does for its own legacy file.
    """
    settings = json_settings.load_settings()
    folder = settings.get("selected_dataset_folder", "")
    if not folder:
        return []

    project = {
        "id": f"proj_{secrets.token_hex(4)}",
        "name": "My Project",
        "task_type": "detection",
        "created_at": datetime.now().isoformat(timespec='seconds'),
    }
    for key, default in PROJECT_DEFAULTS.items():
        project[key] = settings.get(key, default)

    projects = [project]
    _save_raw(projects)
    return projects


def list_projects():
    """
    Returns all projects, migrating the legacy single-dataset settings into
    a first project the first time this is called if no projects file exists yet.

    Returns:
        list[dict]: Project records.
    """
    raw = _load_raw()
    if raw is None:
        return _migrate_from_settings()
    return raw


def get_project(project_id):
    """
    Returns a single project by id, or None if it doesn't exist.
    """
    for project in list_projects():
        if project.get("id") == project_id:
            return project
    return None


def create_project(name, task_type):
    """
    Creates a new project with default (empty) dataset/model configuration.

    Args:
        name (str): Display name for the project.
        task_type (str): One of TASK_TYPES.

    Returns:
        dict or None: The created project, or None if inputs were invalid.
    """
    name = (name or "").strip()
    if not name or task_type not in TASK_TYPES:
        return None

    project = {
        "id": f"proj_{secrets.token_hex(4)}",
        "name": name,
        "task_type": task_type,
        "created_at": datetime.now().isoformat(timespec='seconds'),
    }
    project.update(PROJECT_DEFAULTS)

    projects = list_projects()
    projects.append(project)
    if not _save_raw(projects):
        return None
    return project


def update_project(project_id, patch):
    """
    Merges `patch` into the given project's stored fields and saves.

    Returns:
        dict or None: The updated project, or None if it doesn't exist.
    """
    projects = list_projects()
    for project in projects:
        if project.get("id") == project_id:
            project.update(patch)
            if not _save_raw(projects):
                return None
            return project
    return None


def delete_project(project_id):
    """
    Removes a project from the registry. Does not touch the project's
    dataset folder or any files on disk - only the registry entry.

    Returns:
        bool: True if a project was found and removed.
    """
    projects = list_projects()
    remaining = [p for p in projects if p.get("id") != project_id]
    if len(remaining) == len(projects):
        return False
    return _save_raw(remaining)
