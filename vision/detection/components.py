from __future__ import annotations

import cv2
import numpy as np

from ..core.types import Box


def label_components(
    mask: np.ndarray,
    *,
    connectivity: int = 8,
):
    """
    Label connected components in a binary mask.

    Returns:
        num_labels
        labels
        stats
        centroids
    """

    if connectivity not in (4, 8):
        raise ValueError(
            "connectivity must be 4 or 8."
        )

    if mask.dtype != np.uint8:
        mask = np.where(
            mask > 0,
            255,
            0,
        ).astype(np.uint8)

    return cv2.connectedComponentsWithStats(
        mask,
        connectivity=connectivity,
    )


def component_boxes(
    mask: np.ndarray,
    *,
    connectivity: int = 8,
    min_area: int = 1,
) -> list[Box]:
    """Extract bounding boxes from connected components."""

    (
        num_labels,
        _,
        stats,
        _,
    ) = label_components(
        mask,
        connectivity=connectivity,
    )

    boxes: list[Box] = []

    for label in range(1, num_labels):
        x = int(
            stats[label, cv2.CC_STAT_LEFT]
        )
        y = int(
            stats[label, cv2.CC_STAT_TOP]
        )
        width = int(
            stats[label, cv2.CC_STAT_WIDTH]
        )
        height = int(
            stats[label, cv2.CC_STAT_HEIGHT]
        )
        area = int(
            stats[label, cv2.CC_STAT_AREA]
        )

        if area < min_area:
            continue

        boxes.append(
            Box(
                x1=x,
                y1=y,
                x2=x + width,
                y2=y + height,
                area=area,
            )
        )

    return boxes


class ComponentsMixin:
    """Connected-component operations for ImageProcessor."""

    def _as_mask(self) -> np.ndarray:
        """Convert the current image into a binary mask."""

        if self.is_gray:
            data = self.uint8
        else:
            data = self.to_grayscale().uint8

        return np.where(
            data > 0,
            255,
            0,
        ).astype(np.uint8)

    def connected_components(
        self,
        *,
        connectivity: int = 8,
    ):
        """Find connected components."""

        mask = self._as_mask()

        return label_components(
            mask,
            connectivity=connectivity,
        )

    def bounding_boxes(
        self,
        *,
        connectivity: int = 8,
        min_area: int = 1,
    ) -> list[Box]:
        """Return bounding boxes of connected components."""

        mask = self._as_mask()

        return component_boxes(
            mask,
            connectivity=connectivity,
            min_area=min_area,
        )

    def remove_small_objects(
        self,
        min_area: int = 100,
        *,
        connectivity: int = 8,
    ):
        """Remove connected components smaller than min_area."""

        mask = self._as_mask()

        (
            num_labels,
            labels,
            stats,
            _,
        ) = cv2.connectedComponentsWithStats(
            mask,
            connectivity=connectivity,
        )

        # Look every pixel's label up in a table of which labels are big
        # enough, instead of a pass over the image for each component.
        keep = stats[:, cv2.CC_STAT_AREA] >= min_area

        keep[0] = False

        result = np.where(
            keep[labels],
            255,
            0,
        ).astype(np.uint8)

        return self._like(
            result,
            color_order="GRAY",
        )