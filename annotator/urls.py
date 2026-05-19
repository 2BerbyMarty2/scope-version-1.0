"""
Module: urls.py (annotator app)
Description: URL routing configuration for the annotator application.
Maps specific URL paths to their corresponding view functions.
"""
from django.urls import path
from . import views

urlpatterns = [
    path('', views.dashboard, name='dashboard'),
    path('annotator/', views.annotator, name='annotator'),
    path('settings/', views.settings_view, name='settings'),
    
    # API endpoints
    path('api/settings/', views.api_settings, name='api_settings'),
    path('api/images/', views.api_images, name='api_images'),
    path('api/image_serve/', views.api_image_serve, name='api_image_serve'),
    path('api/annotations/', views.api_annotations, name='api_annotations'),
    path('api/export/', views.api_export, name='api_export'),
]
