"""
Module: annotation_engine.py
Description: Handles reading and writing of bounding box annotations.
It specifically implements the YOLO annotation standard, where labels are saved
in `.txt` files alongside the images using normalized coordinates:
<class_id> <x_center> <y_center> <width> <height>
"""
import os

from services.image_loader import resolve_safe_path, get_images_from_folder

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
    txt_path = resolve_safe_path(folder_path, txt_filename)
    if not txt_path:
        return False

    try:
        for ann in annotations:
            if not _is_valid_annotation(ann):
                raise ValueError(f"Invalid annotation: {ann}")

        with open(txt_path, 'w') as f:
            for ann in annotations:
                line = f"{ann['class_id']} {ann['x_center']:.6f} {ann['y_center']:.6f} {ann['width']:.6f} {ann['height']:.6f}\n"
                f.write(line)
        return True
    except Exception as e:
        print(f"Error saving annotation {txt_path}: {e}")
        return False

def _is_valid_annotation(ann):
    """
    Validates that an annotation dict has an integer class_id and normalized
    (0-1) float coordinates, matching the constraints of the YOLO label format.
    """
    try:
        if int(ann['class_id']) < 0:
            return False
        for key in ('x_center', 'y_center', 'width', 'height'):
            if not (0.0 <= float(ann[key]) <= 1.0):
                return False
        return True
    except (KeyError, TypeError, ValueError):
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
    txt_path = resolve_safe_path(folder_path, txt_filename)

    annotations = []
    if txt_path and os.path.exists(txt_path):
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

def get_dataset_summary(folder_path, class_labels=None):
    """
    Summarizes annotation coverage for a dataset folder: how many images are
    annotated and how many bounding boxes exist per class - used to warn the
    user before they kick off a training run on too little (or unbalanced) data.

    Args:
        folder_path (str): The absolute path to the directory containing images.
        class_labels (list[str], optional): Class names to map class ids to,
                                             typically the owning project's.

    Returns:
        dict: {'total_images': int, 'annotated_images': int, 'class_counts': {label: count}}
    """
    if not folder_path or not os.path.isdir(folder_path):
        return {'total_images': 0, 'annotated_images': 0, 'class_counts': {}}

    class_labels = class_labels or []
    images = get_images_from_folder(folder_path)

    annotated_images = 0
    class_counts = {}
    for img in images:
        annotations = load_annotation(folder_path, img)
        if annotations:
            annotated_images += 1
        for ann in annotations:
            class_id = ann['class_id']
            label = class_labels[class_id] if 0 <= class_id < len(class_labels) else f"class {class_id}"
            class_counts[label] = class_counts.get(label, 0) + 1

    return {
        'total_images': len(images),
        'annotated_images': annotated_images,
        'class_counts': class_counts,
    }
