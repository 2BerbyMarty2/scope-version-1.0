"""
Module: app.py
Description: The core Flask application server for S.C.O.P.E.
Implements the web routes and JSON REST APIs to interact with the local filesystem and services.
"""
import os
import json
import cv2
from flask import Flask, render_template, jsonify, request, send_file, abort, Response

from services import json_settings, image_loader, annotation_engine, yolo_export, yolo_inference, video_stream, yolo_training

app = Flask(__name__)

# Debug mode is opt-in via env var; the Werkzeug debugger allows arbitrary
# code execution and must never be on if the server is reachable beyond localhost.
app.config['DEBUG'] = os.environ.get('SCOPE_DEBUG', '').lower() in ('1', 'true', 'yes')

@app.route('/')
def dashboard():
    """
    Renders the main dashboard overview page.
    """
    settings = json_settings.load_settings()
    folder_path = settings.get("selected_dataset_folder", "")
    images = image_loader.get_images_from_folder(folder_path) if folder_path else []
    return render_template('dashboard.html', 
                           settings=settings, 
                           image_count=len(images))

@app.route('/annotator/')
def annotator_view():
    """
    Renders the core Canvas-based image annotator interface.
    """
    settings = json_settings.load_settings()
    folder_path = settings.get("selected_dataset_folder", "")
    images = image_loader.get_images_from_folder(folder_path) if folder_path else []
    return render_template('annotator.html',
                           settings=settings,
                           images=images,
                           folder_path=folder_path)

@app.route('/train/')
def train_view():
    """
    Renders the model training page: fine-tune the configured base model on
    the current dataset and save the result under a new name/location.
    """
    settings = json_settings.load_settings()
    return render_template('train.html', settings=settings, base_model_path=yolo_inference.MODEL_PATH)

@app.route('/performance/')
def performance_view():
    """
    Renders a gallery of dataset images with live YOLO predictions drawn on
    them, for visually spot-checking model performance across images.
    """
    settings = json_settings.load_settings()
    folder_path = settings.get("selected_dataset_folder", "")
    images = image_loader.get_images_from_folder(folder_path) if folder_path else []
    return render_template('performance.html', settings=settings, images=images)

@app.route('/video/')
def video_view():
    """
    Renders the video performance viewer: a live MJPEG feed of a local video
    file with YOLO detections drawn on it, for visually assessing the model.
    """
    settings = json_settings.load_settings()
    video_path = settings.get("selected_video_path", "")
    video_info = video_stream.get_video_info(video_path) if video_path else None
    return render_template('video.html', settings=settings, video_info=video_info)

@app.route('/settings/')
def settings_view():
    """
    Renders the settings configuration panel.
    """
    settings = json_settings.load_settings()
    return render_template('settings.html', settings=settings)

# =========================================================================
# API Endpoints
# =========================================================================

@app.route('/api/settings/', methods=['GET', 'POST'])
def api_settings():
    """
    JSON API to retrieve or update project configuration settings.
    """
    if request.method == 'GET':
        return jsonify(json_settings.load_settings())
    
    elif request.method == 'POST':
        try:
            data = request.get_json()
            if not data:
                return jsonify({"success": False, "error": "Invalid JSON body"}), 400
            
            success = json_settings.save_settings(data)
            return jsonify({"success": success})
        except Exception as e:
            return jsonify({"success": False, "error": str(e)}), 400

@app.route('/api/images/')
def api_images():
    """
    Lists filenames of all valid images currently inside the configured dataset directory.
    """
    settings = json_settings.load_settings()
    folder = settings.get("selected_dataset_folder")
    images = image_loader.get_images_from_folder(folder)
    return jsonify({"images": images})

@app.route('/api/image_serve/')
def api_image_serve():
    """
    Securely streams an image from the local filesystem to bypass 
    browser cross-origin local file blockages.
    """
    filename = request.args.get('f')
    if not filename:
        return abort(404, description="Filename parameter 'f' is required")
        
    settings = json_settings.load_settings()
    folder = settings.get("selected_dataset_folder")
    
    path = image_loader.get_image_path(folder, filename)
    if not path:
        return abort(404, description="Image file not found on disk")
        
    try:
        # Flask send_file handles proper Content-Type headers dynamically
        return send_file(path)
    except Exception as e:
        return abort(500, description=f"Error reading image file: {e}")

@app.route('/api/annotations/', methods=['GET', 'POST'])
def api_annotations():
    """
    Loads or saves YOLO bounding boxes.
    """
    settings = json_settings.load_settings()
    folder = settings.get("selected_dataset_folder")
    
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

@app.route('/api/export/', methods=['POST'])
def api_export():
    """
    Triggers YOLO package compilation and data.yaml generation.
    """
    settings = json_settings.load_settings()
    folder = settings.get("selected_dataset_folder")
    if not folder:
        return jsonify({"success": False, "error": "No dataset folder configured"}), 400
        
    result = yolo_export.export_yolo_dataset(folder)
    return jsonify(result)

@app.route('/api/auto_detect/', methods=['POST'])
def api_auto_detect():
    """
    Runs YOLO inference on the selected image file and returns predictions as JSON.
    """
    try:
        body = request.get_json()
        if not body:
            return jsonify({"error": "Invalid request body"}), 400
            
        filename = body.get('f')
        if not filename:
            return jsonify({"error": "Missing filename parameter 'f'"}), 400
            
        settings = json_settings.load_settings()
        folder = settings.get("selected_dataset_folder")
        if not folder:
            return jsonify({"error": "Dataset folder not configured"}), 400
            
        path = image_loader.get_image_path(folder, filename)
        if not path:
            return jsonify({"error": "Image file not found on disk"}), 404
            
        annotations = yolo_inference.detect_objects(path)
        return jsonify({"success": True, "annotations": annotations})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

@app.route('/api/sync_model_classes/', methods=['POST'])
def api_sync_model_classes():
    """
    Syncs the local settings.json class labels with the labels defined in the YOLO model.
    """
    try:
        classes = yolo_inference.get_model_classes()
        if not classes:
            return jsonify({"success": False, "error": "No class labels found in the model"}), 500
            
        # Update settings
        settings = json_settings.load_settings()
        settings["class_labels"] = classes
        
        success = json_settings.save_settings(settings)
        return jsonify({"success": success, "class_labels": classes})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

@app.route('/api/train/', methods=['POST'])
def api_train():
    """
    Starts a background fine-tuning run of the base model on the current
    dataset, saving the result under a user-chosen name and location.
    """
    body = request.get_json()
    if not body:
        return jsonify({"success": False, "error": "Invalid request body"}), 400

    new_model_name = body.get('new_model_name', '')
    save_location = body.get('save_location', '')
    try:
        epochs = int(body.get('epochs', 20))
    except (TypeError, ValueError):
        return jsonify({"success": False, "error": "Epochs must be a number"}), 400

    if epochs < 1 or epochs > 1000:
        return jsonify({"success": False, "error": "Epochs must be between 1 and 1000"}), 400

    result = yolo_training.start_training(new_model_name, save_location, epochs=epochs)
    status_code = 200 if result.get("success") else 400
    return jsonify(result), status_code

@app.route('/api/train_status/')
def api_train_status():
    """
    Returns the current/last training job's progress and status.
    """
    return jsonify(yolo_training.get_status())

@app.route('/api/annotated_image_serve/')
def api_annotated_image_serve():
    """
    Runs YOLO inference on a dataset image and streams back a JPEG with the
    predicted bounding boxes, labels, and confidence scores drawn on it.
    """
    filename = request.args.get('f')
    if not filename:
        return abort(404, description="Filename parameter 'f' is required")

    settings = json_settings.load_settings()
    folder = settings.get("selected_dataset_folder")

    path = image_loader.get_image_path(folder, filename)
    if not path:
        return abort(404, description="Image file not found on disk")

    try:
        conf = settings.get("confidence_threshold", 0.25)
        annotated = yolo_inference.annotate_image_file(path, conf=conf)
        ok, buffer = cv2.imencode('.jpg', annotated)
        if not ok:
            return abort(500, description="Failed to encode annotated image")
        return Response(buffer.tobytes(), mimetype='image/jpeg')
    except Exception as e:
        return abort(500, description=f"Error running inference on image: {e}")

@app.route('/api/video_feed/')
def api_video_feed():
    """
    Streams a local video file as MJPEG with live YOLO detections drawn on
    each frame, so model performance can be visually reviewed in the browser.
    """
    settings = json_settings.load_settings()
    video_path = settings.get("selected_video_path", "")

    if not video_path or not video_stream.get_video_info(video_path):
        return abort(404, description="No valid video configured. Set 'selected_video_path' in Settings.")

    conf = settings.get("confidence_threshold", 0.25)
    return Response(
        video_stream.generate_annotated_stream(video_path, conf=conf),
        mimetype='multipart/x-mixed-replace; boundary=frame'
    )

if __name__ == '__main__':
    # Start local development server on default port 5000
    app.run(host='127.0.0.1', port=5000, debug=app.config['DEBUG'])
