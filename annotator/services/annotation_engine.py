"""
Module: annotation_engine.py
Description: Handles reading and writing of bounding box annotations.
It specifically implements the YOLO annotation standard, where labels are saved
in `.txt` files alongside the images using normalized coordinates:
<class_id> <x_center> <y_center> <width> <height>
"""
import os

def save_annotation(folder_path, image_filename, annotations):
    """
    Saves a list of bounding box annotations for a given image into a YOLO formatted .txt file.
    The text file will be created in the same directory as the image.
    
    Args:
        folder_path (str): The absolute path to the directory containing the image.
        image_filename (str): The name of the image file (e.g., 'image.jpg').
        annotations (list[dict]): A list of annotation dictionaries containing:
            - class_id (int)
            - x_center (float): Normalized (0-1)
            - y_center (float): Normalized (0-1)
            - width (float): Normalized (0-1)
            - height (float): Normalized (0-1)
            
    Returns:
        bool: True if saving was successful, False otherwise.
    """
    if not folder_path or not image_filename:
        return False
        
    base_name = os.path.splitext(image_filename)[0]
    txt_filename = f"{base_name}.txt"
    txt_path = os.path.join(folder_path, txt_filename)
    
    try:
        with open(txt_path, 'w') as f:
            for ann in annotations:
                line = f"{ann['class_id']} {ann['x_center']:.6f} {ann['y_center']:.6f} {ann['width']:.6f} {ann['height']:.6f}\n"
                f.write(line)
        return True
    except Exception as e:
        print(f"Error saving annotation {txt_path}: {e}")
        return False

def load_annotation(folder_path, image_filename):
    """
    Loads YOLO formatted annotations from a .txt file corresponding to the given image.
    
    Args:
        folder_path (str): The absolute path to the directory containing the image.
        image_filename (str): The name of the image file (e.g., 'image.jpg').
        
    Returns:
        list[dict]: A list of annotation dictionaries parsed from the file.
                    Returns an empty list if the file does not exist or cannot be read.
    """
    if not folder_path or not image_filename:
        return []
        
    base_name = os.path.splitext(image_filename)[0]
    txt_filename = f"{base_name}.txt"
    txt_path = os.path.join(folder_path, txt_filename)
    
    annotations = []
    if os.path.exists(txt_path):
        try:
            with open(txt_path, 'r') as f:
                for line in f:
                    parts = line.strip().split()
                    if len(parts) == 5:
                        annotations.append({
                            'class_id': int(parts[0]),
                            'x_center': float(parts[1]),
                            'y_center': float(parts[2]),
                            'width': float(parts[3]),
                            'height': float(parts[4])
                        })
        except Exception as e:
            print(f"Error loading annotation {txt_path}: {e}")
            
    return annotations
