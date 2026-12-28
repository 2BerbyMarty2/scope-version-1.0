from __future__ import annotations

import cv2
import numpy as np


class WatershedMixin:
    """Watershed segmentation operations."""

    def watershed(
        self,
        *,
        distance_ratio: float = 0.5,
    ):
        """
        Perform watershed segmentation.

        Returns:
            ImageProcessor containing watershed labels.
        """

        if not 0 < distance_ratio < 1:
            raise ValueError(
                "distance_ratio must be between 0 and 1."
            )

        image = self.to_bgr().uint8

        if hasattr(self, "_as_mask"):
            mask = self._as_mask()
        else:
            gray = self.to_grayscale().uint8

            _, mask = cv2.threshold(
                gray,
                0,
                255,
                cv2.THRESH_BINARY
                + cv2.THRESH_OTSU,
            )

        distance = cv2.distanceTransform(
            mask,
            cv2.DIST_L2,
            5,
        )

        if distance.max() <= 0:
            # Nothing to split: everything is background (label 1),
            # as in the labels of a normal run.
            return self._like(
                np.ones(
                    mask.shape,
                    dtype=np.int32,
                ),
                color_order="GRAY",
            )

        foreground_threshold = (
            float(distance.max())
            * distance_ratio
        )

        sure_foreground = np.uint8(
            distance > foreground_threshold
        ) * 255

        kernel = np.ones(
            (3, 3),
            dtype=np.uint8,
        )

        sure_background = cv2.dilate(
            mask,
            kernel,
            iterations=1,
        )

        unknown = cv2.subtract(
            sure_background,
            sure_foreground,
        )

        _, markers = cv2.connectedComponents(
            sure_foreground
        )

        markers = markers + 1

        markers[unknown == 255] = 0

        cv2.watershed(
            image,
            markers,
        )

        return self._like(
            markers,
            color_order="GRAY",
        )

    def watershed_mask(
        self,
        *,
        distance_ratio: float = 0.5,
    ):
        """
        Return watershed result as a binary mask.
        """

        labels = self.watershed(
            distance_ratio=distance_ratio,
        ).array

        result = np.where(
            labels > 1,
            255,
            0,
        ).astype(np.uint8)

        return self._like(
            result,
            color_order="GRAY",
        )