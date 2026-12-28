from __future__ import annotations

from dataclasses import dataclass
from typing import Tuple

import numpy as np


@dataclass(frozen=True)
class Box:
    """Axis-aligned bounding box."""

    x1: int
    y1: int
    x2: int
    y2: int
    area: int | None = None

    @property
    def width(self) -> int:
        return max(0, self.x2 - self.x1)

    @property
    def height(self) -> int:
        return max(0, self.y2 - self.y1)

    @property
    def center(self) -> Tuple[float, float]:
        return (
            (self.x1 + self.x2) / 2.0,
            (self.y1 + self.y2) / 2.0,
        )

    @property
    def xyxy(self) -> Tuple[int, int, int, int]:
        return self.x1, self.y1, self.x2, self.y2

    @property
    def xywh(self) -> Tuple[int, int, int, int]:
        return (
            self.x1,
            self.y1,
            self.width,
            self.height,
        )

    def to_yolo(
        self,
        image_width: int,
        image_height: int,
    ) -> Tuple[float, float, float, float]:
        """Convert the box to normalized YOLO format."""

        cx, cy = self.center

        return (
            cx / image_width,
            cy / image_height,
            self.width / image_width,
            self.height / image_height,
        )

    def iou(self, other: "Box") -> float:
        """Calculate Intersection over Union with another box."""

        ix1 = max(self.x1, other.x1)
        iy1 = max(self.y1, other.y1)
        ix2 = min(self.x2, other.x2)
        iy2 = min(self.y2, other.y2)

        intersection_width = max(0, ix2 - ix1)
        intersection_height = max(0, iy2 - iy1)

        intersection = intersection_width * intersection_height

        area_a = self.width * self.height
        area_b = other.width * other.height

        union = area_a + area_b - intersection

        if union <= 0:
            return 0.0

        return intersection / union


@dataclass(frozen=True)
class Gradients:
    """Image gradient information."""

    gx: np.ndarray
    gy: np.ndarray
    magnitude: np.ndarray
    angle: np.ndarray


@dataclass(frozen=True)
class Letterbox:
    """Information required to map between original and letterboxed images."""

    scale: float
    pad_left: int
    pad_top: int
    original_size: Tuple[int, int]
    canvas_size: Tuple[int, int]

    def to_original(
        self,
        x: float,
        y: float,
    ) -> Tuple[float, float]:
        """Convert canvas coordinates to original-image coordinates."""

        original_x = (x - self.pad_left) / self.scale
        original_y = (y - self.pad_top) / self.scale

        return original_x, original_y

    def to_canvas(
        self,
        x: float,
        y: float,
    ) -> Tuple[float, float]:
        """Convert original-image coordinates to canvas coordinates."""

        canvas_x = x * self.scale + self.pad_left
        canvas_y = y * self.scale + self.pad_top

        return canvas_x, canvas_y