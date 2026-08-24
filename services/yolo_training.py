"""
Module: yolo_training.py
Description: Runs YOLO fine-tuning as a background job, starting from the
project's existing model weights and the currently annotated dataset, then
saves the resulting weights under a user-chosen name and location so the
original model is never overwritten.
"""
import os
import re
import shutil
import threading

from services.json_settings import load_settings
from services.yolo_export import export_yolo_dataset
from services.yolo_inference import MODEL_PATH

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RUNS_DIR = os.path.join(BASE_DIR, 'runs', 'train_tmp')

_lock = threading.Lock()
_state = {
    "status": "idle",       # idle | running | completed | error
    "message": "",
    "epoch": 0,
    "total_epochs": 0,
    "output_path": None,
}

def get_status():
    """
    Returns a snapshot of the current/last training job's state.
    """
    with _lock:
        return dict(_state)

def _set_state(**kwargs):
    with _lock:
        _state.update(kwargs)

def _safe_run_name(new_model_name):
    """
    Derives a filesystem-safe run/base name from the user-provided model name,
    stripping any path separators or traversal attempts.
    """
    name = os.path.splitext(new_model_name.strip())[0]
    name = re.sub(r'[^A-Za-z0-9_\-]+', '_', name)
    return name or "trained_model"

def start_training(new_model_name, save_location, epochs=20, base_model_path=None):
    """
    Kicks off a background fine-tuning run. Only one run is allowed at a time.

    Args:
        new_model_name (str): Desired filename (with or without .pt) for the trained copy.
        save_location (str): Absolute directory to copy the resulting weights into.
        epochs (int): Number of training epochs.
        base_model_path (str, optional): Weights to start from. Defaults to the
                                          project's configured model.

    Returns:
        dict: {"success": bool, "error": str (optional)}
    """
    if not new_model_name or not new_model_name.strip():
        return {"success": False, "error": "A name for the trained model is required"}
    if not save_location or not save_location.strip():
        return {"success": False, "error": "A save location is required"}

    with _lock:
        if _state["status"] == "running":
            return {"success": False, "error": "A training run is already in progress"}
        _state.update({"status": "running", "message": "Preparing dataset...", "epoch": 0, "total_epochs": epochs, "output_path": None})

    thread = threading.Thread(
        target=_run_training,
        args=(new_model_name.strip(), save_location.strip(), epochs, base_model_path or MODEL_PATH),
        daemon=True,
    )
    thread.start()
    return {"success": True}

def _run_training(new_model_name, save_location, epochs, base_model_path):
    run_name = _safe_run_name(new_model_name)
    try:
        settings = load_settings()
        folder = settings.get("selected_dataset_folder")
        if not folder or not os.path.isdir(folder):
            raise RuntimeError("No valid dataset folder configured in Settings")

        export_result = export_yolo_dataset(folder)
        if not export_result.get("success"):
            raise RuntimeError(f"Dataset export failed: {export_result.get('error')}")
        if not export_result.get("count"):
            raise RuntimeError("No annotated images found to train on")

        data_yaml = os.path.join(export_result["export_dir"], "data.yaml")

        if not os.path.exists(base_model_path):
            raise RuntimeError(f"Base model not found at: {base_model_path}")

        _set_state(message="Loading base model...")

        # Lazy import: ultralytics is heavy and only needed for training/inference.
        from ultralytics import YOLO
        model = YOLO(base_model_path)

        def on_epoch_end(trainer):
            _set_state(
                epoch=int(trainer.epoch) + 1,
                total_epochs=int(trainer.epochs),
                message=f"Training epoch {trainer.epoch + 1}/{trainer.epochs}...",
            )

        model.add_callback("on_train_epoch_end", on_epoch_end)

        _set_state(message="Training started...")
        model.train(data=data_yaml, epochs=epochs, project=RUNS_DIR, name=run_name, exist_ok=True, verbose=False)

        best_weights = os.path.join(RUNS_DIR, run_name, "weights", "best.pt")
        if not os.path.exists(best_weights):
            raise RuntimeError("Training finished but no weights file was produced")

        final_filename = new_model_name if new_model_name.lower().endswith(".pt") else f"{new_model_name}.pt"
        os.makedirs(save_location, exist_ok=True)
        dest_path = os.path.join(save_location, final_filename)
        shutil.copy2(best_weights, dest_path)

        _set_state(status="completed", message="Training complete", output_path=dest_path)
    except Exception as e:
        print(f"Error during training run '{run_name}': {e}")
        _set_state(status="error", message=str(e))
    finally:
        # Clean up the intermediate run directory; the saved copy is what matters.
        run_dir = os.path.join(RUNS_DIR, run_name)
        try:
            if os.path.isdir(run_dir):
                shutil.rmtree(run_dir)
        except Exception as cleanup_err:
            print(f"Error cleaning up training run directory {run_dir}: {cleanup_err}")
