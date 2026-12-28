"""Diagnostics for the computer S.C.O.P.E. runs on: system, GPU, storage, network, devices, Python environment and image processing speed."""

from .devices import DeviceDiagnostics
from .diagnostics import ComputerDiagnostics
from .environment import EnvironmentDiagnostics
from .gpu import GPUDiagnostics
from .image_diagnostics import ImageDiagnostics
from .storage_network import StorageNetworkDiagnostics
from .system import SystemDiagnostics

__all__ = [
    "ComputerDiagnostics",
    "DeviceDiagnostics",
    "EnvironmentDiagnostics",
    "GPUDiagnostics",
    "ImageDiagnostics",
    "StorageNetworkDiagnostics",
    "SystemDiagnostics",
]
