"""
Module: yolo_export.py
Description: Packages an annotated dataset into the official directory
structure required by the YOLO machine learning framework.
It isolates annotated images and their corresponding labels into an `export/` directory
and generates a valid `data.yaml` configuration file.
"""
import os
import random
import shutil
import yaml

from services.image_loader import get_images_from_folder

# Below this many annotated images, a train/val split would leave too few
# examples in one side to be meaningful, so we fall back to using all of
# them for both instead of splitting.
MIN_IMAGES_FOR_SPLIT = 10

# Fixed seed so the same dataset always splits the same way between runs.
SPLIT_SEED = 42

def _copy_pairs(folder_path, images_dir, labels_dir, filenames):
    os.makedirs(images_dir, exist_ok=True)
    os.makedirs(labels_dir, exist_ok=True)
    for img in filenames:
        base_name = os.path.splitext(img)[0]
        shutil.copy2(os.path.join(folder_path, img), os.path.join(images_dir, img))
        shutil.copy2(os.path.join(folder_path, f"{base_name}.txt"), os.path.join(labels_dir, f"{base_name}.txt"))

def export_yolo_dataset(folder_path, class_labels=None, export_location='', val_split=0.0):
    """
    Exports the dataset into a strict YOLO format ready for model training.

    This function:
    1. Creates an 'export' subdirectory within the provided `folder_path`.
    2. Scans for images that have a corresponding `.txt` annotation file.
    3. Copies the annotated images to `export/images/` (or `export/images/train`
       and `export/images/val` when splitting).
    4. Copies the corresponding labels alongside them.
    5. Generates a `data.yaml` file containing the paths and class metadata.

    Args:
        folder_path (str): The absolute path to the local directory containing raw images.
        class_labels (list[str], optional): Class names to write into data.yaml,
                                             typically the owning project's.
        export_location (str, optional): Custom absolute directory to export
                                          into. Defaults to `<folder_path>/export`.
        val_split (float): Fraction (0-1) of annotated images to hold out as a
                            validation set, kept separate from training images.
                            0 (default) keeps the original behavior - every
                            annotated image goes into a single shared set,
                            used for both train and val - which is what the
                            plain dataset packaging export still wants.

    Returns:
        dict: A status dictionary containing:
              - 'success' (bool): Whether the export succeeded.
              - 'count' (int, optional): The number of images successfully exported.
              - 'export_dir' (str, optional): The path to the export directory.
              - 'warning' (str, optional): Set if a requested split fell back to unsplit.
              - 'error' (str, optional): Error message if the export failed.
    """
    if not folder_path or not os.path.isdir(folder_path):
        return {"success": False, "error": "Invalid folder path"}

    class_labels = class_labels or []

    # Check for custom user-configured export/save location
    custom_location = (export_location or '').strip()
    export_dir = custom_location if custom_location else os.path.join(folder_path, 'export')

    try:
        images = get_images_from_folder(folder_path)
        annotated = [
            img for img in images
            if os.path.exists(os.path.join(folder_path, f"{os.path.splitext(img)[0]}.txt"))
        ]

        use_split = val_split > 0 and len(annotated) >= MIN_IMAGES_FOR_SPLIT
        warning = None
        if val_split > 0 and not use_split:
            warning = f"Only {len(annotated)} annotated image(s) - too few to split; using all images for both train and val."

        if use_split:
            shuffled = annotated[:]
            random.Random(SPLIT_SEED).shuffle(shuffled)
            val_count = max(1, round(len(shuffled) * val_split))
            val_images = shuffled[:val_count]
            train_images = shuffled[val_count:]

            _copy_pairs(folder_path, os.path.join(export_dir, 'images', 'train'), os.path.join(export_dir, 'labels', 'train'), train_images)
            _copy_pairs(folder_path, os.path.join(export_dir, 'images', 'val'), os.path.join(export_dir, 'labels', 'val'), val_images)

            data_yaml = {
                'train': './images/train',
                'val': './images/val',
                'nc': len(class_labels),
                'names': class_labels,
            }
        else:
            _copy_pairs(folder_path, os.path.join(export_dir, 'images'), os.path.join(export_dir, 'labels'), annotated)

            data_yaml = {
                'train': './images',  # Relative to data.yaml
                'val': './images',    # No split requested (or too few images) - same set for both
                'nc': len(class_labels),
                'names': class_labels,
            }

        yaml_path = os.path.join(export_dir, 'data.yaml')
        with open(yaml_path, 'w') as f:
            yaml.dump(data_yaml, f, default_flow_style=False)

        result = {"success": True, "count": len(annotated), "export_dir": export_dir}
        if warning:
            result["warning"] = warning
        return result

    except Exception as e:
        print(f"Error during YOLO export: {e}")
        return {"success": False, "error": str(e)}
