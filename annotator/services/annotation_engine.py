import os

def save_annotation(folder_path, image_filename, annotations):
    """
    Saves annotations for an image in YOLO format.
    annotations is a list of dicts: {'class_id': int, 'x_center': float, 'y_center': float, 'width': float, 'height': float}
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
    Loads annotations for an image in YOLO format.
    Returns a list of dicts.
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
