from __future__ import annotations

import cv2
import numpy as np


class ThresholdMixin:
    """Image thresholding operations."""

    def threshold(
        self,
        value=127,
        *,
        max_value=255,
        method=cv2.THRESH_BINARY,
    ):
        gray = self.to_grayscale().uint8

        _, result = cv2.threshold(
            gray,
            float(value),
            float(max_value),
            method,
        )

        return self._like(
            result,
            color_order="GRAY",
        )

    def otsu_value(self):
        gray = self.to_grayscale().uint8

        value, _ = cv2.threshold(
            gray,
            0,
            255,
            cv2.THRESH_BINARY + cv2.THRESH_OTSU,
        )

        return float(value)

    def otsu(
        self,
        *,
        inverse=False,
    ):
        gray = self.to_grayscale().uint8

        method = cv2.THRESH_BINARY

        if inverse:
            method = cv2.THRESH_BINARY_INV

        method |= cv2.THRESH_OTSU

        _, result = cv2.threshold(
            gray,
            0,
            255,
            method,
        )

        return self._like(
            result,
            color_order="GRAY",
        )

    def adaptive_threshold(
        self,
        *,
        max_value=255,
        method=cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        threshold_type=cv2.THRESH_BINARY,
        block_size=11,
        constant=2,
    ):
        if block_size <= 1 or block_size % 2 == 0:
            raise ValueError(
                "block_size must be an odd number greater than 1."
            )

        gray = self.to_grayscale().uint8

        result = cv2.adaptiveThreshold(
            gray,
            max_value,
            method,
            threshold_type,
            block_size,
            constant,
        )

        return self._like(
            result,
            color_order="GRAY",
        )