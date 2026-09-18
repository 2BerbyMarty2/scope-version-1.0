"""
Module: yolo_inference.py
Description: Handles loading the YOLO model and running predictions
to generate bounding boxes for active image files.
"""
import glob
import os
from services.json_settings import load_settings

MODEL_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "models", "YOLO-v11-nano-LeafDetection-v1.pt")
MODELS_DIR = os.path.dirname(MODEL_PATH)

# Cache the model instance globally to avoid loading it on every request
_model_cache = {}

def list_available_models():
    """
    Lists every .pt weights file in the project's models directory, so the UI
    can offer a choice of which trained model to run inference with.

    Returns:
        list[dict]: [{"name": "file.pt", "path": "/abs/path/file.pt"}, ...]
    """
    paths = sorted(glob.glob(os.path.join(MODELS_DIR, "*.pt")))
    return [{"name": os.path.basename(p), "path": p} for p in paths]

def get_yolo_model(model_path=None):
    """
    Loads and caches a YOLO model from disk.

    Args:
        model_path (str, optional): Path to a .pt weights file. Defaults to
                                     the project's configured model.
    """
    # Lazy import to avoid loading issues if ultralytics is not fully installed yet
    from ultralytics import YOLO

    model_path = model_path or MODEL_PATH
    if model_path not in _model_cache:
        if not os.path.exists(model_path):
            raise FileNotFoundError(f"YOLO model file not found at: {model_path}")
        _model_cache[model_path] = YOLO(model_path)
    return _model_cache[model_path]

def get_model_classes():
    """
    Retrieves the class labels mapped inside the YOLO model.
    Returns:
        list[str]: Sorted list of class names according to class IDs.
    """
    try:
        model = get_yolo_model()
        # model.names is a dict: {0: 'class0', 1: 'class1', ...}
        names_dict = model.names
        # Sort by keys to get ordered list of class labels
        sorted_keys = sorted(names_dict.keys())
        return [names_dict[k] for k in sorted_keys]
    except Exception as e:
        print(f"Error loading model classes: {e}")
        return []

def detect_objects(image_path, model_path=None):
    """
    Runs YOLO inference on the image and returns a list of bounding boxes
    in normalized format ready for the annotation engine.

    Args:
        image_path (str): Absolute path to the image file.
        model_path (str, optional): Weights to run. Defaults to the
                                     project's configured model.

    Returns:
        list[dict]: A list of annotations:
            - class_id (int)
            - x_center (float)
            - y_center (float)
            - width (float)
            - height (float)
    """
    if not image_path or not os.path.exists(image_path):
        return []

    try:
        model = get_yolo_model(model_path)

        # Load confidence threshold from settings or default to 0.25
        settings = load_settings()
        conf = settings.get("confidence_threshold", 0.25)
        
        # Run inference
        results = model(image_path, conf=conf)
        
        annotations = []
        for result in results:
            boxes = result.boxes
            for box in boxes:
                # box.xywhn contains normalized center_x, center_y, width, height
                xywhn = box.xywhn[0].tolist()
                class_id = int(box.cls[0].item())
                
                annotations.append({
                    'class_id': class_id,
                    'x_center': float(xywhn[0]),
                    'y_center': float(xywhn[1]),
                    'width': float(xywhn[2]),
                    'height': float(xywhn[3])
                })
        return annotations
    except Exception as e:
        print(f"Error running YOLO inference on {image_path}: {e}")
        raise e

def annotate_frame(frame, conf=None, model_path=None):
    """
    Runs YOLO inference on a single BGR frame (e.g. from a video) and returns
    a copy of the frame with predicted bounding boxes, class names, and
    confidence scores drawn on it. Used to visualize live model performance.

    Args:
        frame (numpy.ndarray): A BGR image frame (as read by OpenCV).
        conf (float, optional): Confidence threshold override. Falls back to
                                 the configured confidence_threshold setting.
        model_path (str, optional): Weights to run. Defaults to the
                                     project's configured model.

    Returns:
        numpy.ndarray: The annotated frame.
    """
    model = get_yolo_model(model_path)

    if conf is None:
        settings = load_settings()
        conf = settings.get("confidence_threshold", 0.25)

    results = model(frame, conf=conf, verbose=False)
    # Ultralytics' own .plot() renders boxes/labels/confidence onto the frame
    return results[0].plot()

def annotate_image_file(image_path, conf=None, model_path=None):
    """
    Runs YOLO inference on an image file and returns a BGR array of the image
    with predicted bounding boxes, class names, and confidence scores drawn on
    it. Used to visually spot-check model performance across a dataset.

    Args:
        image_path (str): Absolute path to the image file.
        conf (float, optional): Confidence threshold override. Falls back to
                                 the configured confidence_threshold setting.
        model_path (str, optional): Weights to run. Defaults to the
                                     project's configured model.

    Returns:
        numpy.ndarray: The annotated image.
    """
    model = get_yolo_model(model_path)

    if conf is None:
        settings = load_settings()
        conf = settings.get("confidence_threshold", 0.25)

    results = model(image_path, conf=conf, verbose=False)
    return results[0].plot()
