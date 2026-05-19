"""
Module: urls.py (scope_project)
Description: Root URL configuration for the S.C.O.P.E. Django project.
It delegates the routing to the annotator app's urls.py for the base path.
"""
from django.contrib import admin
from django.urls import path, include

urlpatterns = [
    path('admin/', admin.site.urls),
    path('', include('annotator.urls')),
]
