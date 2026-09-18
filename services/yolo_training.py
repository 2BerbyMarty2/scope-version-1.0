"""
Module: yolo_training.py
Description: Runs YOLO fine-tuning as a background job, starting from the
project's existing model weights and the currently annotated dataset, then
saves the resulting weights under a user-chosen name and location so the
original model is never overwritten. Also preserves the run's final metrics
and diagnostic plots, and logs every run (completed or failed) to the
training history log.
"""
import csv
import os
import re
import shutil
import threading
from datetime import datetime

from services.yolo_export import export_yolo_dataset
from services.yolo_inference import MODEL_PATH
from services import training_history

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RUNS_DIR = os.path.join(BASE_DIR, 'runs', 'train_tmp')

# Ultralytics' results.csv header names, by version, for the metrics worth
# surfacing to the user. Checked in order; the first present column wins.
METRIC_COLUMNS = {
    'precision': ['metrics/precision(B)', 'metrics/precision'],
    'recall': ['metrics/recall(B)', 'metrics/recall'],
    'mAP50': ['metrics/mAP50(B)', 'metrics/mAP50'],
    'mAP50-95': ['metrics/mAP50-95(B)', 'metrics/mAP50-95'],
    'box_loss': ['train/box_loss'],
    'cls_loss': ['train/cls_loss'],
}

_lock = threading.Lock()
_state = {
    "status": "idle",       # idle | running | completed | error
    "message": "",
    "epoch": 0,
    "total_epochs": 0,
    "output_path": None,
    "report_dir": None,
    "metrics": None,
    "history": [],          # list of {"epoch": int, <metric name>: float, ...} per completed epoch
}

def get_status():
    """
    Returns a snapshot of the current/last training job's state, including a
    copy of the per-epoch metric history collected so far.
    """
    with _lock:
        state = dict(_state)
        state["history"] = list(_state["history"])
        return state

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

def _parse_final_metrics(run_dir):
    """
    Reads the last row of Ultralytics' results.csv (written after every
    epoch) for final-epoch metrics.

    Returns:
        dict: Metric name -> rounded float, only for columns actually found.
    """
    csv_path = os.path.join(run_dir, 'results.csv')
    if not os.path.exists(csv_path):
        return {}

    try:
        with open(csv_path, 'r') as f:
            rows = list(csv.DictReader(f))
        if not rows:
            return {}
        last_row = {k.strip(): v for k, v in rows[-1].items()}

        metrics = {}
        for name, candidates in METRIC_COLUMNS.items():
            for col in candidates:
                if col in last_row:
                    try:
                        metrics[name] = round(float(last_row[col]), 4)
                    except (TypeError, ValueError):
                        pass
                    break
        return metrics
    except Exception as e:
        print(f"Error parsing training metrics from {csv_path}: {e}")
        return {}

def start_training(new_model_name, save_location, dataset_folder, epochs=20, base_model_path=None,
                    class_labels=None, export_location='', imgsz=640, batch=-1, device='', optimizer='auto',
                    val_split=0.2):
    """
    Kicks off a background fine-tuning run. Only one run is allowed at a time.

    Args:
        new_model_name (str): Desired filename (with or without .pt) for the trained copy.
        save_location (str): Absolute directory to copy the resulting weights into.
        dataset_folder (str): Dataset directory to train on.
        epochs (int): Number of training epochs.
        base_model_path (str, optional): Weights to start from. Defaults to
                                          project's configured model.
        class_labels (list[str], optional): Class names for the exported
                                             data.yaml, typically the owning project's.
        export_location (str, optional): Custom directory to export the
                                          training-format dataset into.
        imgsz (int): Training image size in pixels.
        batch (int): Batch size, or -1 for automatic.
        device (str): Ultralytics device string ('' for auto, 'cpu', or '0' for GPU 0).
        optimizer (str): Ultralytics optimizer name, or 'auto'.
        val_split (float): Fraction (0-1) of annotated images held out for validation.

    Returns:
        dict: {"success": bool, "error": str (optional)}
    """
    if not new_model_name or not new_model_name.strip():
        return {"success": False, "error": "A name for the trained model is required"}
    if not save_location or not save_location.strip():
        return {"success": False, "error": "A save location is required"}
    if not dataset_folder or not dataset_folder.strip():
        return {"success": False, "error": "A dataset folder is required"}

    with _lock:
        if _state["status"] == "running":
            return {"success": False, "error": "A training run is already in progress"}
        _state.update({"status": "running", "message": "Preparing dataset...", "epoch": 0,
                        "total_epochs": epochs, "output_path": None, "report_dir": None, "metrics": None,
                        "history": []})

    thread = threading.Thread(
        target=_run_training,
        args=(new_model_name.strip(), save_location.strip(), dataset_folder.strip(), epochs,
              base_model_path or MODEL_PATH, class_labels or [], export_location or '',
              imgsz, batch, device, optimizer, val_split),
        daemon=True,
    )
    thread.start()
    return {"success": True}

def _run_training(new_model_name, save_location, dataset_folder, epochs, base_model_path,
                   class_labels, export_location, imgsz, batch, device, optimizer, val_split):
    run_name = _safe_run_name(new_model_name)
    started_at = datetime.now().isoformat(timespec='seconds')
    history_record = {
        "timestamp": started_at,
        "model_name": new_model_name,
        "dataset_folder": dataset_folder,
        "base_model_path": base_model_path,
        "epochs": epochs,
        "imgsz": imgsz,
        "batch": batch,
        "device": device,
        "optimizer": optimizer,
        "val_split": val_split,
        "status": "error",
        "message": "",
        "metrics": None,
        "output_path": None,
    }

    try:
        if not os.path.isdir(dataset_folder):
            raise RuntimeError("No valid dataset folder configured")

        export_result = export_yolo_dataset(dataset_folder, class_labels=class_labels,
                                             export_location=export_location, val_split=val_split)
        if not export_result.get("success"):
            raise RuntimeError(f"Dataset export failed: {export_result.get('error')}")
        if not export_result.get("count"):
            raise RuntimeError("No annotated images found to train on")
        if export_result.get("warning"):
            _set_state(message=export_result["warning"])

        data_yaml = os.path.join(export_result["export_dir"], "data.yaml")

        if not os.path.exists(base_model_path):
            raise RuntimeError(f"Base model not found at: {base_model_path}")

        _set_state(message="Loading base model...")

        # Lazy import: ultralytics is heavy and only needed for training/inference.
        from ultralytics import YOLO
        model = YOLO(base_model_path)

        def on_epoch_end(trainer):
            epoch_num = int(trainer.epoch) + 1
            total = int(trainer.epochs)

            # Best-effort per-epoch metric snapshot for the live progress
            # chart - trainer.metrics is populated by Ultralytics after each
            # validation pass, using the same column names as results.csv.
            point = {"epoch": epoch_num}
            metrics_dict = dict(getattr(trainer, "metrics", None) or {})
            for name, candidates in METRIC_COLUMNS.items():
                for col in candidates:
                    if col in metrics_dict:
                        try:
                            point[name] = round(float(metrics_dict[col]), 4)
                        except (TypeError, ValueError):
                            pass
                        break

            with _lock:
                _state["history"].append(point)
                _state.update(
                    epoch=epoch_num,
                    total_epochs=total,
                    message=f"Training epoch {epoch_num}/{total}...",
                )

        model.add_callback("on_train_epoch_end", on_epoch_end)

        _set_state(message="Training started...")
        model.train(data=data_yaml, epochs=epochs, imgsz=imgsz, batch=batch, device=device,
                    optimizer=optimizer, project=RUNS_DIR, name=run_name, exist_ok=True, verbose=False)

        run_dir = os.path.join(RUNS_DIR, run_name)
        weights_dir = os.path.join(run_dir, "weights")
        best_weights = os.path.join(weights_dir, "best.pt")
        if not os.path.exists(best_weights):
            raise RuntimeError("Training finished but no weights file was produced")

        final_filename = new_model_name if new_model_name.lower().endswith(".pt") else f"{new_model_name}.pt"
        os.makedirs(save_location, exist_ok=True)
        dest_path = os.path.join(save_location, final_filename)
        shutil.copy2(best_weights, dest_path)

        metrics = _parse_final_metrics(run_dir)

        # Preserve the diagnostic plots next to the saved model before the
        # rest of the (large, checkpoint-heavy) run directory is cleaned up.
        report_dir = os.path.join(save_location, f"{os.path.splitext(final_filename)[0]}_report")
        os.makedirs(report_dir, exist_ok=True)
        for artifact in ("results.png", "confusion_matrix.png", "results.csv"):
            src = os.path.join(run_dir, artifact)
            if os.path.exists(src):
                shutil.copy2(src, os.path.join(report_dir, artifact))

        history_record.update({"status": "completed", "message": "Training complete",
                                "metrics": metrics, "output_path": dest_path})
        _set_state(status="completed", message="Training complete", output_path=dest_path,
                   report_dir=report_dir, metrics=metrics)
    except Exception as e:
        print(f"Error during training run '{run_name}': {e}")
        history_record["message"] = str(e)
        _set_state(status="error", message=str(e))
    finally:
        training_history.append_run(history_record)
        # Clean up the intermediate run directory; the saved copy + report
        # folder above are what matter going forward.
        run_dir = os.path.join(RUNS_DIR, run_name)
        try:
            if os.path.isdir(run_dir):
                shutil.rmtree(run_dir)
        except Exception as cleanup_err:
            print(f"Error cleaning up training run directory {run_dir}: {cleanup_err}")
