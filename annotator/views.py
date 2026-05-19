"""
Module: views.py
Description: Contains Django views and API endpoints for the S.C.O.P.E. annotator.
Handles rendering HTML templates and processing asynchronous AJAX requests from the frontend.
"""
import os
import json
from django.shortcuts import render
from django.http import JsonResponse, HttpResponse, HttpResponseNotFound
from django.views.decorators.csrf import csrf_exempt

from .services import json_settings, image_loader, annotation_engine, yolo_export

def dashboard(request):
    """
    Renders the main dashboard page.
    Provides an overview of the current dataset configuration and image count.
    """
    settings = json_settings.load_settings()
    folder_path = settings.get("selected_dataset_folder", "")
    images = image_loader.get_images_from_folder(folder_path) if folder_path else []
    return render(request, 'annotator/dashboard.html', {
        'settings': settings,
        'image_count': len(images)
    })

def annotator(request):
    """
    Renders the core labeling interface.
    Passes settings and the list of available images as JSON to the frontend Javascript.
    """
    settings = json_settings.load_settings()
    folder_path = settings.get("selected_dataset_folder", "")
    images = image_loader.get_images_from_folder(folder_path) if folder_path else []
    
    return render(request, 'annotator/annotator.html', {
        'settings': json.dumps(settings),
        'images': json.dumps(images),
        'folder_path': folder_path
    })

def settings_view(request):
    """
    Renders the settings configuration page.
    """
    settings = json_settings.load_settings()
    return render(request, 'annotator/settings.html', {
        'settings': settings
    })

@csrf_exempt
def api_settings(request):
    """
    API endpoint to GET or POST application settings.
    POST requests will update the settings.json file.
    """
    if request.method == 'GET':
        return JsonResponse(json_settings.load_settings())
    elif request.method == 'POST':
        try:
            data = json.loads(request.body)
            json_settings.save_settings(data)
            return JsonResponse({"success": True})
        except Exception as e:
            return JsonResponse({"success": False, "error": str(e)}, status=400)
    return JsonResponse({"error": "Method not allowed"}, status=405)

def api_images(request):
    """
    API endpoint to retrieve the list of image filenames in the configured dataset folder.
    """
    settings = json_settings.load_settings()
    folder = settings.get("selected_dataset_folder")
    images = image_loader.get_images_from_folder(folder)
    return JsonResponse({"images": images})

def api_image_serve(request):
    """
    API endpoint to securely serve an image file directly from the local filesystem
    bypassing browser cross-origin local file restrictions.
    Expects 'f' parameter with the filename.
    """
    filename = request.GET.get('f')
    if not filename:
        return HttpResponseNotFound("Image not found")
        
    settings = json_settings.load_settings()
    folder = settings.get("selected_dataset_folder")
    
    path = image_loader.get_image_path(folder, filename)
    if not path:
        return HttpResponseNotFound("Image not found on disk")
        
    try:
        with open(path, 'rb') as f:
            return HttpResponse(f.read(), content_type="image/jpeg") # Defaulting content type for prototype
    except Exception as e:
        return HttpResponseNotFound(f"Error reading image: {e}")

@csrf_exempt
def api_annotations(request):
    """
    API endpoint to GET or POST annotations for a specific image.
    Expects 'f' parameter with the filename (either in query string or POST body).
    POST requests expect a JSON body containing a list of 'annotations'.
    """
    settings = json_settings.load_settings()
    folder = settings.get("selected_dataset_folder")
    filename = request.GET.get('f')
    if not filename and request.method == 'POST':
        try:
            body = json.loads(request.body)
            filename = body.get('f')
        except:
            pass
            
    if not folder or not filename:
        return JsonResponse({"error": "Missing folder or filename"}, status=400)
        
    if request.method == 'GET':
        annotations = annotation_engine.load_annotation(folder, filename)
        return JsonResponse({"annotations": annotations})
        
    elif request.method == 'POST':
        try:
            data = json.loads(request.body)
            annotations = data.get('annotations', [])
            success = annotation_engine.save_annotation(folder, filename, annotations)
            return JsonResponse({"success": success})
        except Exception as e:
            return JsonResponse({"error": str(e)}, status=400)
            
    return JsonResponse({"error": "Method not allowed"}, status=405)

@csrf_exempt
def api_export(request):
    """
    API endpoint to trigger the YOLO dataset export process.
    Must be called via POST.
    """
    if request.method == 'POST':
        settings = json_settings.load_settings()
        folder = settings.get("selected_dataset_folder")
        result = yolo_export.export_yolo_dataset(folder)
        return JsonResponse(result)
    return JsonResponse({"error": "Method not allowed"}, status=405)
