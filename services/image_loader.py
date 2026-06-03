"""
Module: image_loader.py
Description: Responsible for reading the local filesystem to discover and return
valid image files from the user-specified dataset directory. Also provides methods
to securely resolve absolute file paths for serving images to the frontend.
"""
import os
from pathlib import Path

VALID_IMAGE_EXTENSIONS = {'.jpg', '.jpeg', '.png', '.bmp', '.webp'}

def get_images_from_folder(folder_path):
    """
    Scans a local directory and returns a sorted list of image filenames.
    
    Args:
        folder_path (str): Absolute path to the local directory containing images.
        
    Returns:
        list[str]: A sorted list of filenames (e.g., ['img1.jpg', 'img2.png']). 
                   Returns an empty list if the folder does not exist or is invalid.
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
    Resolves the absolute path to a specific image file within the dataset folder.
    Ensures the file actually exists before returning the path.
    
    Args:
        folder_path (str): Absolute path to the local directory.
        filename (str): Name of the image file.
        
    Returns:
        str or None: The absolute path to the file if it exists, otherwise None.
    """
    if not folder_path or not filename:
        return None
    path = os.path.join(folder_path, filename)
    if os.path.exists(path) and os.path.isfile(path):
        return path
    return None
