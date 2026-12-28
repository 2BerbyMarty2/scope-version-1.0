from .core.processor import ImageProcessor as ImageProcessorCore

from .operations.color import ColorMixin
from .operations.enhancement import EnhancementMixin
from .operations.filters import FilterMixin
from .operations.edges import EdgeMixin
from .operations.threshold import ThresholdMixin
from .operations.morphology import MorphologyMixin
from .operations.geometry import GeometryMixin

from .detection.components import ComponentsMixin
from .detection.candidates import CandidateMixin
from .detection.watershed import WatershedMixin

from .visualization.drawing import DrawingMixin

from .pipeline.pipeline import PipelineMixin


class ImageProcessor(
    ColorMixin,
    EnhancementMixin,
    FilterMixin,
    EdgeMixin,
    ThresholdMixin,
    MorphologyMixin,
    GeometryMixin,
    ComponentsMixin,
    CandidateMixin,
    WatershedMixin,
    DrawingMixin,
    PipelineMixin,
    ImageProcessorCore,
):
    """
    Complete image-processing interface.

    All functionality is divided into separate modules,
    while users interact with one ImageProcessor class.
    """

    pass


from .core.types import (
    Box,
    Gradients,
    Letterbox,
)

from .detection.components import (
    label_components,
    component_boxes,
)


__all__ = [
    "ImageProcessor",
    "Box",
    "Gradients",
    "Letterbox",
    "label_components",
    "component_boxes",
]


__version__ = "0.1.0"