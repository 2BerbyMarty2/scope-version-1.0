"""
Module: app.py
Description: The core Flask application server for S.C.O.P.E.
Implements the web routes and JSON REST APIs to interact with the local filesystem and services.
"""
import os
import cv2
from flask import Flask, render_template, jsonify, request, send_file, abort, Response, redirect, url_for

from services import project_store, image_loader, annotation_engine, yolo_export, yolo_inference, video_stream, yolo_training, native_dialog, training_history

app = Flask(__name__)

# Debug mode is opt-in via env var; the Werkzeug debugger allows arbitrary
# code execution and must never be on if the server is reachable beyond localhost.
app.config['DEBUG'] = os.environ.get('SCOPE_DEBUG', '').lower() in ('1', 'true', 'yes')


def _get_project_or_404(project_id):
    project = project_store.get_project(project_id)
    if not project:
        return abort(404, description="Project not found")
    return project

# =========================================================================
# Projects overview
# =========================================================================

@app.route('/')
def overview():
    """
    Renders the projects overview - the app's landing page. Lists every
    project (each scoped to a task type, a dataset folder, and a model) and
    lets the user create, open, or delete one.
    """
    return render_template('overview.html', projects=project_store.list_projects())

@app.route('/api/projects/', methods=['POST'])
def api_create_project():
    """
    Creates a new, empty project with the given name and task type.
    """
    body = request.get_json(silent=True) or {}
    project = project_store.create_project(body.get('name', ''), body.get('task_type', ''))
    if not project:
        return jsonify({"success": False, "error": "A project name and a valid task type are required"}), 400
    return jsonify({"success": True, "project": project})

@app.route('/api/projects/<project_id>/', methods=['DELETE'])
def api_delete_project(project_id):
    """
    Removes a project from the registry. Its dataset folder and files on
    disk are left untouched - only the app's record of it is deleted.
    """
    if not project_store.delete_project(project_id):
        return jsonify({"success": False, "error": "Project not found"}), 404
    return jsonify({"success": True})

# =========================================================================
# Project pages
# =========================================================================

@app.route('/project/<project_id>/')
def dashboard(project_id):
    """
    Renders a project's dashboard: dataset status, YOLO export, and a
    combined model-performance panel (dataset image gallery or live video,
    run through the project's selected model).
    """
    project = _get_project_or_404(project_id)
    folder_path = project.get("selected_dataset_folder", "")
    images = image_loader.get_images_from_folder(folder_path) if folder_path else []

    video_path = project.get("selected_video_path", "")
    video_info = video_stream.get_video_info(video_path) if video_path else None

    return render_template('dashboard.html',
                           project=project,
                           image_count=len(images),
                           images=images,
                           video_info=video_info,
                           dataset_summary=annotation_engine.get_dataset_summary(folder_path, project.get("class_labels")),
                           available_models=yolo_inference.list_available_models())

@app.route('/project/<project_id>/annotator/')
def annotator_view(project_id):
    """
    Renders the core Canvas-based image annotator interface for a project.
    Non-detection projects don't have a working annotator yet, so they get a
    simple "not available" placeholder instead.
    """
    project = _get_project_or_404(project_id)
    if project.get("task_type") != "detection":
        return render_template('task_type_stub.html', project=project, page_name='Annotator')

    folder_path = project.get("selected_dataset_folder", "")
    images = image_loader.get_images_from_folder(folder_path) if folder_path else []
    return render_template('annotator.html',
                           project=project,
                           images=images,
                           folder_path=folder_path)

@app.route('/project/<project_id>/train/')
def train_view(project_id):
    """
    Renders a project's model training page: fine-tune a chosen base model
    on a chosen dataset folder and save the result under a new name/location.
    Non-detection projects don't have a working training pipeline yet, so
    they get a simple "not available" placeholder instead.
    """
    project = _get_project_or_404(project_id)
    if project.get("task_type") != "detection":
        return render_template('task_type_stub.html', project=project, page_name='Train')

    return render_template('train.html',
                           project=project,
                           base_model_path=yolo_inference.MODEL_PATH,
                           default_models_dir=yolo_inference.MODELS_DIR,
                           available_models=yolo_inference.list_available_models(),
                           dataset_summary=annotation_engine.get_dataset_summary(
                               project.get("selected_dataset_folder"), project.get("class_labels")),
                           training_runs=training_history.list_runs())

@app.route('/performance/')
def performance_view():
    """
    Deprecated standalone route; Check Performance now lives on a project's Dashboard page.
    """
    return redirect(url_for('overview'))

@app.route('/video/')
def video_view():
    """
    Deprecated standalone route; the video viewer now lives on a project's Dashboard page.
    """
    return redirect(url_for('overview'))

@app.route('/settings/')
def settings_view():
    """
    Deprecated standalone route; each setting now lives inline on the page
    that uses it (dataset/export paths and class labels on Annotate, video
    path on Dashboard's Model Performance section).
    """
    return redirect(url_for('overview'))

# =========================================================================
# Project-scoped API Endpoints
# =========================================================================

@app.route('/api/project/<project_id>/settings/', methods=['GET', 'POST'])
def api_project_settings(project_id):
    """
    JSON API to retrieve or update a single project's configuration.
    """
    project = _get_project_or_404(project_id)

    if request.method == 'GET':
        return jsonify(project)

    data = request.get_json(silent=True)
    if not data:
        return jsonify({"success": False, "error": "Invalid JSON body"}), 400

    updated = project_store.update_project(project_id, data)
    return jsonify({"success": updated is not None})

@app.route('/api/project/<project_id>/active_model/', methods=['POST'])
def api_active_model(project_id):
    """
    Sets which trained model this project's inference-preview endpoints
    (Dashboard's image/video panels, the annotator's Auto-Detect) should run.
    """
    _get_project_or_404(project_id)
    body = request.get_json(silent=True) or {}

    model_path = body.get('model_path', '')
    if model_path and not os.path.exists(model_path):
        return jsonify({"success": False, "error": "Model file not found on disk"}), 400

    updated = project_store.update_project(project_id, {"active_model_path": model_path})
    return jsonify({"success": updated is not None})

@app.route('/api/project/<project_id>/browse_folder/', methods=['POST'])
def api_browse_folder(project_id):
    """
    Opens a native OS folder-picker dialog on the server machine (which, for
    this local app, is the same machine the browser is on) and saves the
    chosen directory as this project's dataset folder.
    """
    project = _get_project_or_404(project_id)
    try:
        path = native_dialog.pick_folder(initial_dir=project.get("selected_dataset_folder"))
    except Exception as e:
        return jsonify({"success": False, "error": f"Could not open folder picker: {e}"}), 500

    if not path:
        return jsonify({"success": False, "canceled": True})

    updated = project_store.update_project(project_id, {"selected_dataset_folder": path})
    return jsonify({"success": updated is not None, "path": path})

@app.route('/api/project/<project_id>/dataset_summary/')
def api_dataset_summary(project_id):
    """
    Reports annotation coverage (image/class counts) for a dataset folder, so
    the Train page can show readiness at a glance and refresh it live when
    the user picks a different folder without a full page reload.
    """
    project = _get_project_or_404(project_id)
    folder = request.args.get('folder', '')
    return jsonify(annotation_engine.get_dataset_summary(folder, project.get("class_labels")))

@app.route('/api/project/<project_id>/images/')
def api_images(project_id):
    """
    Lists filenames of all valid images currently inside the project's dataset directory.
    """
    project = _get_project_or_404(project_id)
    images = image_loader.get_images_from_folder(project.get("selected_dataset_folder"))
    return jsonify({"images": images})

@app.route('/api/project/<project_id>/image_serve/')
def api_image_serve(project_id):
    """
    Securely streams an image from the local filesystem to bypass
    browser cross-origin local file blockages. The annotator's view-switcher
    tabs (edges, grayscale, etc.) are rendered client-side from this same
    original file via OpenCV.js, so this endpoint always returns the source
    image as-is.
    """
    project = _get_project_or_404(project_id)
    filename = request.args.get('f')
    if not filename:
        return abort(404, description="Filename parameter 'f' is required")

    path = image_loader.get_image_path(project.get("selected_dataset_folder"), filename)
    if not path:
        return abort(404, description="Image file not found on disk")

    try:
        # Flask send_file handles proper Content-Type headers dynamically
        return send_file(path)
    except Exception as e:
        return abort(500, description=f"Error reading image file: {e}")

@app.route('/api/project/<project_id>/annotations/', methods=['GET', 'POST'])
def api_annotations(project_id):
    """
    Loads or saves YOLO bounding boxes for a project's dataset.
    """
    project = _get_project_or_404(project_id)
    folder = project.get("selected_dataset_folder")

    if not folder:
        return jsonify({"error": "Dataset folder not configured"}), 400

    if request.method == 'GET':
        filename = request.args.get('f')
        if not filename:
            return jsonify({"error": "Missing filename parameter 'f'"}), 400

        annotations = annotation_engine.load_annotation(folder, filename)
        return jsonify({"annotations": annotations})

    elif request.method == 'POST':
        try:
            body = request.get_json()
            if not body:
                return jsonify({"error": "Invalid request body"}), 400

            filename = body.get('f')
            annotations = body.get('annotations', [])

            if not filename:
                return jsonify({"error": "Missing filename parameter 'f'"}), 400

            success = annotation_engine.save_annotation(folder, filename, annotations)
            return jsonify({"success": success})
        except Exception as e:
            return jsonify({"error": str(e)}), 400

@app.route('/api/project/<project_id>/export/', methods=['POST'])
def api_export(project_id):
    """
    Triggers YOLO package compilation and data.yaml generation for a project.
    """
    project = _get_project_or_404(project_id)
    folder = project.get("selected_dataset_folder")
    if not folder:
        return jsonify({"success": False, "error": "No dataset folder configured"}), 400

    result = yolo_export.export_yolo_dataset(
        folder, class_labels=project.get("class_labels"), export_location=project.get("export_location"))
    return jsonify(result)

@app.route('/api/project/<project_id>/auto_detect/', methods=['POST'])
def api_auto_detect(project_id):
    """
    Runs YOLO inference on the selected image file and returns predictions as JSON.
    """
    project = _get_project_or_404(project_id)
    try:
        body = request.get_json()
        if not body:
            return jsonify({"error": "Invalid request body"}), 400

        filename = body.get('f')
        if not filename:
            return jsonify({"error": "Missing filename parameter 'f'"}), 400

        folder = project.get("selected_dataset_folder")
        if not folder:
            return jsonify({"error": "Dataset folder not configured"}), 400

        path = image_loader.get_image_path(folder, filename)
        if not path:
            return jsonify({"error": "Image file not found on disk"}), 404

        annotations = yolo_inference.detect_objects(path, model_path=project.get("active_model_path") or None)
        return jsonify({"success": True, "annotations": annotations})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

@app.route('/api/project/<project_id>/sync_model_classes/', methods=['POST'])
def api_sync_model_classes(project_id):
    """
    Syncs a project's class labels with the labels defined in its YOLO model.
    """
    _get_project_or_404(project_id)
    try:
        classes = yolo_inference.get_model_classes()
        if not classes:
            return jsonify({"success": False, "error": "No class labels found in the model"}), 500

        updated = project_store.update_project(project_id, {"class_labels": classes})
        return jsonify({"success": updated is not None, "class_labels": classes})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

@app.route('/api/project/<project_id>/train/', methods=['POST'])
def api_train(project_id):
    """
    Starts a background fine-tuning run of the base model on the project's
    dataset, saving the result under a user-chosen name and location.
    """
    project = _get_project_or_404(project_id)
    body = request.get_json()
    if not body:
        return jsonify({"success": False, "error": "Invalid request body"}), 400

    new_model_name = body.get('new_model_name', '')
    save_location = body.get('save_location', '')
    dataset_folder = body.get('dataset_folder', '').strip() or project.get("selected_dataset_folder", "")
    base_model_path = body.get('base_model_path') or None
    device_map = {'auto': '', 'cpu': 'cpu', 'gpu': '0'}
    device = device_map.get(body.get('device', 'auto'), '')
    optimizer = body.get('optimizer', 'auto')
    try:
        epochs = int(body.get('epochs', 20))
    except (TypeError, ValueError):
        return jsonify({"success": False, "error": "Epochs must be a number"}), 400
    try:
        imgsz = int(body.get('imgsz', 640))
    except (TypeError, ValueError):
        return jsonify({"success": False, "error": "Image size must be a number"}), 400
    try:
        batch = int(body.get('batch', -1))
    except (TypeError, ValueError):
        return jsonify({"success": False, "error": "Batch size must be a number"}), 400
    try:
        val_split = float(body.get('val_split', 0.2))
    except (TypeError, ValueError):
        return jsonify({"success": False, "error": "Validation split must be a number"}), 400

    if epochs < 1 or epochs > 1000:
        return jsonify({"success": False, "error": "Epochs must be between 1 and 1000"}), 400
    if val_split < 0 or val_split >= 1:
        return jsonify({"success": False, "error": "Validation split must be between 0 and 1"}), 400

    result = yolo_training.start_training(
        new_model_name, save_location, dataset_folder, epochs=epochs, base_model_path=base_model_path,
        class_labels=project.get("class_labels"), export_location=project.get("export_location"),
        imgsz=imgsz, batch=batch, device=device, optimizer=optimizer, val_split=val_split)
    status_code = 200 if result.get("success") else 400
    return jsonify(result), status_code

@app.route('/api/project/<project_id>/train_status/')
def api_train_status(project_id):
    """
    Returns the current/last training job's progress and status, including
    the per-epoch metric history collected so far for the live progress chart.
    Training itself is a single global job (only one run at a time, across
    all projects), so this is the same status regardless of project_id - it's
    namespaced under the project purely for routing consistency with the
    Train page that polls it.
    """
    _get_project_or_404(project_id)
    return jsonify(yolo_training.get_status())

@app.route('/api/training_report_image/')
def api_training_report_image():
    """
    Serves a diagnostic plot (results.png, confusion_matrix.png) generated by
    a completed training run, from that run's saved report directory.
    """
    report_dir = request.args.get('dir')
    filename = request.args.get('f')
    if not report_dir or not filename:
        return abort(404, description="Both 'dir' and 'f' parameters are required")
    if filename not in ('results.png', 'confusion_matrix.png'):
        return abort(404, description="Unsupported report file")
    # Report directories are only ever created by yolo_training.py using this
    # naming convention - narrows this endpoint to app-generated report
    # folders rather than any directory the client cares to name.
    if not os.path.basename(os.path.normpath(report_dir)).endswith('_report'):
        return abort(404, description="Not a valid report directory")

    path = image_loader.resolve_safe_path(report_dir, filename)
    if not path or not os.path.isfile(path):
        return abort(404, description="Report image not found")

    try:
        return send_file(path)
    except Exception as e:
        return abort(500, description=f"Error reading report image: {e}")

@app.route('/api/project/<project_id>/annotated_image_serve/')
def api_annotated_image_serve(project_id):
    """
    Runs YOLO inference on a dataset image and streams back a JPEG with the
    predicted bounding boxes, labels, and confidence scores drawn on it.
    """
    project = _get_project_or_404(project_id)
    filename = request.args.get('f')
    if not filename:
        return abort(404, description="Filename parameter 'f' is required")

    path = image_loader.get_image_path(project.get("selected_dataset_folder"), filename)
    if not path:
        return abort(404, description="Image file not found on disk")

    try:
        conf = project.get("confidence_threshold", 0.25)
        annotated = yolo_inference.annotate_image_file(path, conf=conf, model_path=project.get("active_model_path") or None)
        ok, buffer = cv2.imencode('.jpg', annotated)
        if not ok:
            return abort(500, description="Failed to encode annotated image")
        return Response(buffer.tobytes(), mimetype='image/jpeg')
    except Exception as e:
        return abort(500, description=f"Error running inference on image: {e}")

@app.route('/api/project/<project_id>/video_feed/')
def api_video_feed(project_id):
    """
    Streams a local video file as MJPEG with live YOLO detections drawn on
    each frame, so model performance can be visually reviewed in the browser.
    """
    project = _get_project_or_404(project_id)
    video_path = project.get("selected_video_path", "")

    if not video_path or not video_stream.get_video_info(video_path):
        return abort(404, description="No valid video configured. Set a video file on the Dashboard.")

    conf = project.get("confidence_threshold", 0.25)
    return Response(
        video_stream.generate_annotated_stream(video_path, conf=conf, model_path=project.get("active_model_path") or None),
        mimetype='multipart/x-mixed-replace; boundary=frame'
    )

# =========================================================================
# Global API Endpoints (not scoped to any single project)
# =========================================================================

@app.route('/api/models/')
def api_models():
    """
    Lists the trained .pt weight files available for inference, so the UI can
    offer a choice of which model to run.
    """
    return jsonify({"models": yolo_inference.list_available_models()})

@app.route('/api/pick_folder/', methods=['POST'])
def api_pick_folder():
    """
    Opens a native folder-picker dialog and returns the chosen path without
    saving it anywhere - used by form fields (Train) that have their own
    explicit save step.
    """
    body = request.get_json(silent=True) or {}
    try:
        path = native_dialog.pick_folder(initial_dir=body.get('initial_dir'))
    except Exception as e:
        return jsonify({"success": False, "error": f"Could not open folder picker: {e}"}), 500

    if not path:
        return jsonify({"success": False, "canceled": True})
    return jsonify({"success": True, "path": path})

@app.route('/api/pick_video_file/', methods=['POST'])
def api_pick_video_file():
    """
    Opens a native file-picker dialog scoped to video files and returns the
    chosen path without saving it anywhere.
    """
    body = request.get_json(silent=True) or {}
    try:
        path = native_dialog.pick_file(initial_dir=body.get('initial_dir'), title='Select Video File')
    except Exception as e:
        return jsonify({"success": False, "error": f"Could not open file picker: {e}"}), 500

    if not path:
        return jsonify({"success": False, "canceled": True})
    return jsonify({"success": True, "path": path})

@app.route('/api/pick_model_file/', methods=['POST'])
def api_pick_model_file():
    """
    Opens a native file-picker dialog scoped to model weight files and
    returns the chosen path without saving it anywhere - the "get a model
    and add a file location" path for a project's model, as an alternative
    to picking one already in models/.
    """
    body = request.get_json(silent=True) or {}
    try:
        path = native_dialog.pick_file(initial_dir=body.get('initial_dir'), title='Select Model File (.pt)')
    except Exception as e:
        return jsonify({"success": False, "error": f"Could not open file picker: {e}"}), 500

    if not path:
        return jsonify({"success": False, "canceled": True})
    return jsonify({"success": True, "path": path})

if __name__ == '__main__':
    # Port 5000 is claimed by macOS's AirPlay Receiver (ControlCenter) on
    # Monterey+, which returns a misleading 403 for any non-AirPlay request -
    # 5050 avoids that conflict.
    # threaded=True lets other pages/requests stay responsive while a native
    # folder/file picker dialog is open (native_dialog.py runs pickers via
    # osascript, a separate OS process, so this is thread-safe unlike the
    # tkinter approach it replaced).
    app.run(host='127.0.0.1', port=5050, debug=app.config['DEBUG'], threaded=True)
