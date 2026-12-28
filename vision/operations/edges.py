from __future__ import annotations

import cv2
import numpy as np

from ..core.types import Gradients


_MAX_SOBEL_KSIZE = 31
_SOBEL3_GAIN = 1.0


def _gradient_pair(
    image: np.ndarray,
    dx: int,
    dy: int,
    *,
    ksize: int = 3,
    scale: float = 1.0,
):
    gx = cv2.Sobel(
        image,
        cv2.CV_32F,
        dx,
        0,
        ksize=ksize,
        scale=scale,
    )

    gy = cv2.Sobel(
        image,
        cv2.CV_32F,
        0,
        dy,
        ksize=ksize,
        scale=scale,
    )

    return gx, gy


class EdgeMixin:
    """Gradient and edge detection operations."""

    def gradients(
        self,
        *,
        ksize=3,
    ) -> Gradients:
        if ksize <= 0 or ksize % 2 == 0:
            raise ValueError(
                "ksize must be a positive odd number."
            )

        if ksize > _MAX_SOBEL_KSIZE:
            raise ValueError(
                f"ksize cannot exceed {_MAX_SOBEL_KSIZE}."
            )

        gray = self.to_grayscale().uint8

        gx = cv2.Sobel(
            gray,
            cv2.CV_32F,
            1,
            0,
            ksize=ksize,
        )

        gy = cv2.Sobel(
            gray,
            cv2.CV_32F,
            0,
            1,
            ksize=ksize,
        )

        magnitude = cv2.magnitude(
            gx,
            gy,
        )

        angle = cv2.phase(
            gx,
            gy,
            angleInDegrees=True,
        )

        return Gradients(
            gx=gx,
            gy=gy,
            magnitude=magnitude,
            angle=angle,
        )

    def _edge_map(
        self,
        dx,
        dy,
        *,
        ksize=3,
        scale=1.0,
    ):
        gray = self.to_grayscale().uint8

        result = cv2.Sobel(
            gray,
            cv2.CV_32F,
            dx,
            dy,
            ksize=ksize,
            scale=scale,
        )

        magnitude = np.abs(result)

        magnitude = cv2.normalize(
            magnitude,
            None,
            0,
            255,
            cv2.NORM_MINMAX,
        )

        magnitude = magnitude.astype(
            np.uint8
        )

        return self._like(
            magnitude,
            color_order="GRAY",
        )

    def sobel(
        self,
        *,
        dx=1,
        dy=0,
        ksize=3,
        scale=1.0,
    ):
        return self._edge_map(
            dx,
            dy,
            ksize=ksize,
            scale=scale,
        )

    def scharr(
        self,
        *,
        dx=1,
        dy=0,
        scale=1.0,
    ):
        gray = self.to_grayscale().uint8

        result = cv2.Scharr(
            gray,
            cv2.CV_32F,
            dx,
            dy,
            scale=scale,
        )

        magnitude = np.abs(result)

        magnitude = cv2.normalize(
            magnitude,
            None,
            0,
            255,
            cv2.NORM_MINMAX,
        )

        magnitude = magnitude.astype(
            np.uint8
        )

        return self._like(
            magnitude,
            color_order="GRAY",
        )

    def prewitt(
        self,
        *,
        dx=1,
        dy=0,
    ):
        gray = self.to_grayscale().float32

        kernel_x = np.array(
            [
                [-1, 0, 1],
                [-1, 0, 1],
                [-1, 0, 1],
            ],
            dtype=np.float32,
        )

        kernel_y = np.array(
            [
                [-1, -1, -1],
                [0, 0, 0],
                [1, 1, 1],
            ],
            dtype=np.float32,
        )

        kernel = kernel_x if dx else kernel_y

        result = cv2.filter2D(
            gray,
            cv2.CV_32F,
            kernel,
        )

        result = np.abs(result)

        result = cv2.normalize(
            result,
            None,
            0,
            255,
            cv2.NORM_MINMAX,
        )

        result = result.astype(
            np.uint8
        )

        return self._like(
            result,
            color_order="GRAY",
        )

    def laplacian(
        self,
        *,
        ksize=3,
    ):
        if ksize % 2 == 0 or ksize <= 0:
            raise ValueError(
                "ksize must be positive and odd."
            )

        gray = self.to_grayscale().uint8

        result = cv2.Laplacian(
            gray,
            cv2.CV_32F,
            ksize=ksize,
        )

        result = np.abs(result)

        result = cv2.normalize(
            result,
            None,
            0,
            255,
            cv2.NORM_MINMAX,
        )

        result = result.astype(
            np.uint8
        )

        return self._like(
            result,
            color_order="GRAY",
        )

    def canny(
        self,
        threshold1=100,
        threshold2=200,
        *,
        aperture_size=3,
        l2_gradient=False,
    ):
        gray = self.to_grayscale().uint8

        result = cv2.Canny(
            gray,
            threshold1=float(threshold1),
            threshold2=float(threshold2),
            apertureSize=int(aperture_size),
            L2gradient=bool(l2_gradient),
        )

        return self._like(
            result,
            color_order="GRAY",
        )