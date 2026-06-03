"""
Module: yolo_export.py
Description: Packages an annotated dataset into the official directory
structure required by the YOLO machine learning framework.
It isolates annotated images and their corresponding labels into an `export/` directory
and generates a valid `data.yaml` configuration file.
"""
import os
import shutil
import yaml

from services.json_settings import load_settings
from services.image_loader import get_images_from_folder

def export_yolo_dataset(folder_path):
    """
    Exports the dataset into a strict YOLO format ready for model training.
    
    This function:
    1. Creates an 'export' subdirectory within the provided `folder_path`.
    2. Scans for images that have a corresponding `.txt` annotation file.
    3. Copies the annotated images to `export/images/`.
    4. Copies the corresponding labels to `export/labels/`.
    5. Generates a `data.yaml` file containing the paths and class metadata.
    
    Args:
        folder_path (str): The absolute path to the local directory containing raw images.
        
    Returns:
        dict: A status dictionary containing:
              - 'success' (bool): Whether the export succeeded.
              - 'count' (int, optional): The number of images successfully exported.
              - 'export_dir' (str, optional): The path to the export directory.
              - 'error' (str, optional): Error message if the export failed.
    """
    if not folder_path or not os.path.isdir(folder_path):
        return {"success": False, "error": "Invalid folder path"}
        
    settings = load_settings()
    class_labels = settings.get("class_labels", [])
    
    # Check for custom user-configured export/save location
    custom_location = settings.get("export_location", "").strip()
    if custom_location:
        export_dir = custom_location
    else:
        export_dir = os.path.join(folder_path, 'export')
        
    images_dir = os.path.join(export_dir, 'images')
    labels_dir = os.path.join(export_dir, 'labels')
    
    try:
        os.makedirs(images_dir, exist_ok=True)
        os.makedirs(labels_dir, exist_ok=True)
        
        images = get_images_from_folder(folder_path)
        count = 0
        
        for img in images:
            img_path = os.path.join(folder_path, img)
            base_name = os.path.splitext(img)[0]
            txt_filename = f"{base_name}.txt"
            txt_path = os.path.join(folder_path, txt_filename)
            
            # Only export if annotation exists
            if os.path.exists(txt_path):
                # Copy image
                shutil.copy2(img_path, os.path.join(images_dir, img))
                # Copy label
                shutil.copy2(txt_path, os.path.join(labels_dir, txt_filename))
                count += 1
                
        # Generate data.yaml
        data_yaml = {
            'train': './images', # Relative to data.yaml
            'val': './images',   # For prototype, use same for train/val
            'nc': len(class_labels),
            'names': class_labels
        }
        
        yaml_path = os.path.join(export_dir, 'data.yaml')
        with open(yaml_path, 'w') as f:
            yaml.dump(data_yaml, f, default_flow_style=False)
            
        return {"success": True, "count": count, "export_dir": export_dir}
        
    except Exception as e:
        print(f"Error during YOLO export: {e}")
        return {"success": False, "error": str(e)}
