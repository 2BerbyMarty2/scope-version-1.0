"""
Module: json_settings.py
Description: Handles the loading, saving, and updating of the application's configuration
settings. Since S.C.O.P.E. is designed to be database-free for settings, all configuration
is stored locally in a JSON file.
"""
import json
import os
from pathlib import Path

# Base dir of the project (workspace root)
BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / 'data'
SETTINGS_FILE = DATA_DIR / 'settings.json'

DEFAULT_SETTINGS = {
    "selected_dataset_folder": "",
    "export_location": "",
    "class_labels": ["object"],
    "image_size": 640,
    "export_format": "YOLO",
    "confidence_threshold": 0.5,
    "selected_video_path": "",
    "active_model_path": ""
}

def _ensure_data_dir():
    """
    Helper function to ensure that the data directory exists.
    If the directory does not exist, it creates the directory tree.
    """
    if not DATA_DIR.exists():
        DATA_DIR.mkdir(parents=True, exist_ok=True)

def load_settings():
    """
    Loads settings from the JSON configuration file.
    If the file does not exist, it falls back to DEFAULT_SETTINGS, saves them, and returns them.
    Also ensures that all keys present in DEFAULT_SETTINGS are returned even if missing in the file.
    
    Returns:
        dict: The loaded settings dictionary.
    """
    _ensure_data_dir()
    
    # Proactive migration: check if annotator/data/settings.json exists to preserve user's settings!
    old_settings_file = BASE_DIR / 'annotator' / 'data' / 'settings.json'
    if not SETTINGS_FILE.exists() and old_settings_file.exists():
        try:
            with open(old_settings_file, 'r') as f:
                old_data = json.load(f)
                save_settings(old_data)
        except Exception as e:
            print(f"Migration error reading old settings: {e}")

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
    """
    Saves the provided settings dictionary to the JSON configuration file.
    
    Args:
        settings (dict): The settings dictionary to save.
        
    Returns:
        bool: True if save was successful, False otherwise.
    """
    _ensure_data_dir()
    try:
        with open(SETTINGS_FILE, 'w') as f:
            json.dump(settings, f, indent=4)
        return True
    except Exception as e:
        print(f"Error saving settings: {e}")
        return False

def update_setting(key, value):
    """
    Updates a single setting key with a new value and saves the configuration.
    
    Args:
        key (str): The configuration key to update.
        value (any): The new value to set.
        
    Returns:
        bool: True if update was successful, False otherwise.
    """
    settings = load_settings()
    settings[key] = value
    return save_settings(settings)
