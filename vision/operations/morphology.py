from __future__ import annotations

import cv2
import numpy as np


_STRUCTURING_ELEMENTS = {
    "rect": cv2.MORPH_RECT,
    "ellipse": cv2.MORPH_ELLIPSE,
    "cross": cv2.MORPH_CROSS,
}


def _structuring_element(
    shape="rect",
    ksize=3,
):
    if isinstance(ksize, int):
        ksize = (ksize, ksize)

    if (
        ksize[0] <= 0
        or ksize[1] <= 0
        or ksize[0] % 2 == 0
        or ksize[1] % 2 == 0
    ):
        raise ValueError(
            "Kernel dimensions must be positive odd numbers."
        )

    shape = shape.lower()

    if shape not in _STRUCTURING_ELEMENTS:
        raise ValueError(
            f"Unknown structuring element: {shape}"
        )

    return cv2.getStructuringElement(
        _STRUCTURING_ELEMENTS[shape],
        tuple(ksize),
    )


class MorphologyMixin:
    """
    Morphological operations.

    Connected components, bounding boxes and watershed are in
    detection/; fill_holes needs _as_mask from ComponentsMixin.
    """

    def erode(
        self,
        ksize=3,
        *,
        iterations=1,
        shape="rect",
    ):
        kernel = _structuring_element(
            shape,
            ksize,
        )

        result = cv2.erode(
            self._data,
            kernel,
            iterations=int(iterations),
        )

        return self._like(result)

    def dilate(
        self,
        ksize=3,
        *,
        iterations=1,
        shape="rect",
    ):
        kernel = _structuring_element(
            shape,
            ksize,
        )

        result = cv2.dilate(
            self._data,
            kernel,
            iterations=int(iterations),
        )

        return self._like(result)

    def opening(
        self,
        ksize=3,
        *,
        iterations=1,
        shape="rect",
    ):
        kernel = _structuring_element(
            shape,
            ksize,
        )

        result = cv2.morphologyEx(
            self._data,
            cv2.MORPH_OPEN,
            kernel,
            iterations=int(iterations),
        )

        return self._like(result)

    def closing(
        self,
        ksize=3,
        *,
        iterations=1,
        shape="rect",
    ):
        kernel = _structuring_element(
            shape,
            ksize,
        )

        result = cv2.morphologyEx(
            self._data,
            cv2.MORPH_CLOSE,
            kernel,
            iterations=int(iterations),
        )

        return self._like(result)

    def morph_gradient(
        self,
        ksize=3,
        *,
        shape="rect",
    ):
        kernel = _structuring_element(
            shape,
            ksize,
        )

        result = cv2.morphologyEx(
            self._data,
            cv2.MORPH_GRADIENT,
            kernel,
        )

        return self._like(result)

    def fill_holes(self):
        """
        Fill the background areas that a shape completely encloses.

        The mask is padded with one row of background first, so the flood
        starts outside every shape whatever pixel (0, 0) is, and reaches
        all the background that touches an edge of the image.
        """

        mask = self._as_mask()

        h, w = mask.shape

        padded = cv2.copyMakeBorder(
            mask,
            1,
            1,
            1,
            1,
            cv2.BORDER_CONSTANT,
            value=0,
        )

        flood_mask = np.zeros(
            (h + 4, w + 4),
            dtype=np.uint8,
        )

        cv2.floodFill(
            padded,
            flood_mask,
            (0, 0),
            255,
            flags=4,
        )

        holes = cv2.bitwise_not(
            padded[1:-1, 1:-1]
        )

        result = cv2.bitwise_or(
            mask,
            holes,
        )

        return self._like(
            result,
            color_order="GRAY",
        )
