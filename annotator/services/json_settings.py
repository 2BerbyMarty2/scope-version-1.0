import json
import os
from pathlib import Path

# Base dir of the Django project
BASE_DIR = Path(__file__).resolve().parent.parent.parent
DATA_DIR = BASE_DIR / 'annotator' / 'data'
SETTINGS_FILE = DATA_DIR / 'settings.json'

DEFAULT_SETTINGS = {
    "selected_dataset_folder": "",
    "class_labels": ["object"],
    "image_size": 640,
    "export_format": "YOLO",
    "confidence_threshold": 0.5
}

def _ensure_data_dir():
    if not DATA_DIR.exists():
        DATA_DIR.mkdir(parents=True, exist_ok=True)

def load_settings():
    _ensure_data_dir()
    if not SETTINGS_FILE.exists():
        save_settings(DEFAULT_SETTINGS)
        return DEFAULT_SETTINGS
    
    try:
        with open(SETTINGS_FILE, 'r') as f:
            data = json.load(f)
            # Merge with defaults to ensure all keys exist
            settings = DEFAULT_SETTINGS.copy()
            settings.update(data)
            return settings
    except Exception as e:
        print(f"Error loading settings: {e}")
        return DEFAULT_SETTINGS

def save_settings(settings):
    _ensure_data_dir()
    try:
        with open(SETTINGS_FILE, 'w') as f:
            json.dump(settings, f, indent=4)
        return True
    except Exception as e:
        print(f"Error saving settings: {e}")
        return False

def update_setting(key, value):
    settings = load_settings()
    settings[key] = value
    return save_settings(settings)
