from __future__ import annotations

import cv2
import numpy as np


class FilterMixin:
    """Smoothing and filtering operations."""

    def box_blur(
        self,
        ksize=3,
        *,
        normalize=True,
        border_type=cv2.BORDER_DEFAULT,
    ):
        if isinstance(ksize, int):
            ksize = (ksize, ksize)

        result = cv2.boxFilter(
            self._data,
            ddepth=-1,
            ksize=tuple(ksize),
            normalize=normalize,
            borderType=border_type,
        )

        return self._like(result)

    def gaussian_blur(
        self,
        ksize=5,
        sigma_x=0.0,
        sigma_y=0.0,
        *,
        border_type=cv2.BORDER_DEFAULT,
    ):
        if isinstance(ksize, int):
            ksize = (ksize, ksize)

        if ksize[0] % 2 == 0 or ksize[1] % 2 == 0:
            raise ValueError(
                "Gaussian kernel size must be odd."
            )

        result = cv2.GaussianBlur(
            self._data,
            tuple(ksize),
            sigmaX=float(sigma_x),
            sigmaY=float(sigma_y),
            borderType=border_type,
        )

        return self._like(result)

    def median_blur(
        self,
        ksize=5,
    ):
        if ksize % 2 == 0 or ksize <= 1:
            raise ValueError(
                "Median kernel size must be odd and greater than 1."
            )

        result = cv2.medianBlur(
            self._data,
            int(ksize),
        )

        return self._like(result)

    def bilateral_filter(
        self,
        diameter=9,
        sigma_color=75.0,
        sigma_space=75.0,
    ):
        result = cv2.bilateralFilter(
            self._data,
            int(diameter),
            float(sigma_color),
            float(sigma_space),
        )

        return self._like(result)

    def sharpen(
        self,
        amount=1.0,
        *,
        sigma=1.0,
    ):
        """
        Sharpen using an unsharp-mask approach.
        """

        blurred = cv2.GaussianBlur(
            self._data,
            (0, 0),
            sigmaX=float(sigma),
        )

        result = cv2.addWeighted(
            self._data,
            1.0 + float(amount),
            blurred,
            -float(amount),
            0,
        )

        return self._like(result)