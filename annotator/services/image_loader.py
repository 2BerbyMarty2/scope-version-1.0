import os
from pathlib import Path

VALID_IMAGE_EXTENSIONS = {'.jpg', '.jpeg', '.png', '.bmp', '.webp'}

def get_images_from_folder(folder_path):
    """
    Returns a list of image filenames in the given folder.
    """
    if not folder_path or not os.path.isdir(folder_path):
        return []
    
    images = []
    try:
        for filename in os.listdir(folder_path):
            ext = os.path.splitext(filename)[1].lower()
            if ext in VALID_IMAGE_EXTENSIONS:
                images.append(filename)
        # Sort for consistent navigation
        images.sort()
    except Exception as e:
        print(f"Error reading directory {folder_path}: {e}")
        
    return images

def get_image_path(folder_path, filename):
    """
    Returns the absolute path to an image file.
    """
    if not folder_path or not filename:
        return None
    path = os.path.join(folder_path, filename)
    if os.path.exists(path) and os.path.isfile(path):
        return path
    return None
