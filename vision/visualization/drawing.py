from __future__ import annotations

from typing import Iterable

import cv2
import numpy as np

from ..core.types import Box


class DrawingMixin:
    """Drawing and visualization operations."""

    def draw_boxes(
        self,
        boxes: Iterable[Box],
        *,
        color=(0, 255, 0),
        thickness=2,
        labels: list[str] | None = None,
        font_scale=0.5,
    ):
        """
        Draw bounding boxes on the image.

        Returns a new ImageProcessor.
        """

        image = self.to_bgr().uint8.copy()

        boxes = list(boxes)

        if labels is not None:
            if len(labels) != len(boxes):
                raise ValueError(
                    "labels and boxes must have the same length."
                )

        for index, box in enumerate(boxes):
            # x2 and y2 are exclusive, cv2 draws up to and including them.
            cv2.rectangle(
                image,
                (box.x1, box.y1),
                (box.x2 - 1, box.y2 - 1),
                color,
                int(thickness),
            )

            if labels is not None:
                label = labels[index]

                (text_width, text_height), baseline = (
                    cv2.getTextSize(
                        label,
                        cv2.FONT_HERSHEY_SIMPLEX,
                        font_scale,
                        1,
                    )
                )

                text_y = max(
                    box.y1,
                    text_height + baseline,
                )

                cv2.rectangle(
                    image,
                    (
                        box.x1,
                        text_y - text_height - baseline,
                    ),
                    (
                        box.x1 + text_width,
                        text_y,
                    ),
                    color,
                    -1,
                )

                cv2.putText(
                    image,
                    label,
                    (
                        box.x1,
                        text_y - baseline,
                    ),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    font_scale,
                    (0, 0, 0),
                    1,
                    cv2.LINE_AA,
                )

        return self._like(
            image,
            color_order="BGR",
        )

    def overlay(
        self,
        overlay,
        *,
        alpha=0.5,
    ):
        """
        Blend another image with the current image.
        """

        if not hasattr(overlay, "to_bgr"):
            overlay = self.__class__(
                np.asarray(overlay),
            )

        self._validate_same_size(
            overlay.array
        )

        base = self.to_bgr().uint8

        overlay = overlay.to_bgr().uint8

        alpha = float(alpha)

        if not 0 <= alpha <= 1:
            raise ValueError(
                "alpha must be between 0 and 1."
            )

        result = cv2.addWeighted(
            base,
            1.0 - alpha,
            overlay,
            alpha,
            0,
        )

        return self._like(
            result,
            color_order="BGR",
        )

    def draw_points(
        self,
        points,
        *,
        radius=3,
        color=(0, 0, 255),
        thickness=-1,
    ):
        """Draw points on the image."""

        image = self.to_bgr().uint8.copy()

        for x, y in points:
            cv2.circle(
                image,
                (int(x), int(y)),
                int(radius),
                color,
                int(thickness),
            )

        return self._like(
            image,
            color_order="BGR",
        )

    def draw_contours(
        self,
        contours,
        *,
        color=(0, 255, 0),
        thickness=2,
    ):
        """Draw contours."""

        image = self.to_bgr().uint8.copy()

        cv2.drawContours(
            image,
            contours,
            -1,
            color,
            int(thickness),
        )

        return self._like(
            image,
            color_order="BGR",
        )