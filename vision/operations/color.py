from __future__ import annotations

import cv2
import numpy as np


class ColorMixin:
    """Color conversion and color-based operations."""

    def _with_order(self, data, color_order):
        return self._like(data, color_order=color_order)

    def to_grayscale(self):
        if self.is_gray:
            if self._data.ndim == 2:
                return self._like(
                    self._data,
                    color_order="GRAY",
                )

            return self._like(
                self._data[:, :, 0],
                color_order="GRAY",
            )

        if self._color_order == "RGB":
            gray = cv2.cvtColor(
                self._data,
                cv2.COLOR_RGB2GRAY,
            )

        elif self._color_order == "RGBA":
            gray = cv2.cvtColor(
                self._data,
                cv2.COLOR_RGBA2GRAY,
            )

        elif self._color_order == "BGRA":
            gray = cv2.cvtColor(
                self._data,
                cv2.COLOR_BGRA2GRAY,
            )

        elif self._color_order in ("HSV", "LAB"):
            gray = cv2.cvtColor(
                self.to_bgr().array,
                cv2.COLOR_BGR2GRAY,
            )

        else:
            gray = cv2.cvtColor(
                self._data,
                cv2.COLOR_BGR2GRAY,
            )

        return self._like(
            gray,
            color_order="GRAY",
        )

    def to_rgb(self):
        if self._color_order == "RGB":
            return self._like(
                self._data,
                color_order="RGB",
            )

        if self._color_order == "RGBA":
            rgb = cv2.cvtColor(
                self._data,
                cv2.COLOR_RGBA2RGB,
            )

        elif self._color_order == "BGRA":
            rgb = cv2.cvtColor(
                self._data,
                cv2.COLOR_BGRA2RGB,
            )

        elif self._color_order == "GRAY":
            rgb = cv2.cvtColor(
                self._data,
                cv2.COLOR_GRAY2RGB,
            )

        elif self._color_order == "HSV":
            rgb = cv2.cvtColor(
                self._data,
                cv2.COLOR_HSV2RGB,
            )

        elif self._color_order == "LAB":
            rgb = cv2.cvtColor(
                self._data,
                cv2.COLOR_LAB2RGB,
            )

        else:
            rgb = cv2.cvtColor(
                self._data,
                cv2.COLOR_BGR2RGB,
            )

        return self._like(
            rgb,
            color_order="RGB",
        )

    def to_bgr(self):
        if self._color_order == "BGR":
            return self._like(
                self._data,
                color_order="BGR",
            )

        if self._color_order == "BGRA":
            bgr = cv2.cvtColor(
                self._data,
                cv2.COLOR_BGRA2BGR,
            )

        elif self._color_order == "RGBA":
            bgr = cv2.cvtColor(
                self._data,
                cv2.COLOR_RGBA2BGR,
            )

        elif self._color_order == "GRAY":
            bgr = cv2.cvtColor(
                self._data,
                cv2.COLOR_GRAY2BGR,
            )

        elif self._color_order == "HSV":
            bgr = cv2.cvtColor(
                self._data,
                cv2.COLOR_HSV2BGR,
            )

        elif self._color_order == "LAB":
            bgr = cv2.cvtColor(
                self._data,
                cv2.COLOR_LAB2BGR,
            )

        else:
            bgr = cv2.cvtColor(
                self._data,
                cv2.COLOR_RGB2BGR,
            )

        return self._like(
            bgr,
            color_order="BGR",
        )

    def _convert(self, code, color_order):
        data = cv2.cvtColor(
            self._data,
            code,
        )

        return self._like(
            data,
            color_order=color_order,
        )

    def to_hsv(self):
        if self._color_order == "HSV":
            return self.copy()

        if self._color_order in ("RGB", "RGBA"):
            rgb = self.to_rgb().array
            hsv = cv2.cvtColor(
                rgb,
                cv2.COLOR_RGB2HSV,
            )
        else:
            bgr = self.to_bgr().array
            hsv = cv2.cvtColor(
                bgr,
                cv2.COLOR_BGR2HSV,
            )

        return self._like(
            hsv,
            color_order="HSV",
        )

    def to_lab(self):
        if self._color_order == "LAB":
            return self.copy()

        if self._color_order in ("RGB", "RGBA"):
            rgb = self.to_rgb().array
            lab = cv2.cvtColor(
                rgb,
                cv2.COLOR_RGB2LAB,
            )
        else:
            bgr = self.to_bgr().array
            lab = cv2.cvtColor(
                bgr,
                cv2.COLOR_BGR2LAB,
            )

        return self._like(
            lab,
            color_order="LAB",
        )

    def color_mask(
        self,
        lower,
        upper,
        *,
        color_space="HSV",
    ):
        color_space = color_space.upper()

        if color_space == "HSV":
            converted = self.to_hsv().array

        elif color_space == "LAB":
            converted = self.to_lab().array

        elif color_space == "RGB":
            converted = self.to_rgb().array

        elif color_space == "BGR":
            converted = self.to_bgr().array

        else:
            raise ValueError(
                "color_space must be HSV, LAB, RGB, or BGR."
            )

        lower = np.asarray(
            lower,
            dtype=converted.dtype,
        )

        upper = np.asarray(
            upper,
            dtype=converted.dtype,
        )

        mask = cv2.inRange(
            converted,
            lower,
            upper,
        )

        return self._like(
            mask,
            color_order="GRAY",
        )

    def split_channels(self):
        if self._data.ndim == 2:
            return [self._like(
                self._data,
                color_order="GRAY",
            )]

        channels = cv2.split(self._data)

        return [
            self._like(
                channel,
                color_order="GRAY",
            )
            for channel in channels
        ]

    def _luminance_split(self):
        gray = self.to_grayscale().array

        return self._like(
            gray,
            color_order="GRAY",
        )