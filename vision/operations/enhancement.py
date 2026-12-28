from __future__ import annotations

import cv2
import numpy as np


class EnhancementMixin:
    """Brightness, contrast, gamma and histogram operations."""

    def invert(self):
        if np.issubdtype(
            self._data.dtype,
            np.integer,
        ):
            info = np.iinfo(self._data.dtype)

            result = info.max - self._data

        else:
            data = self._data.astype(
                np.float32,
            )

            min_value = float(np.min(data))
            max_value = float(np.max(data))

            result = (
                min_value
                + max_value
                - data
            )

        return self._like(result)

    def brightness_contrast(
        self,
        brightness=0.0,
        contrast=1.0,
    ):
        """
        Adjust brightness and contrast.

        brightness:
            Pixel offset.

        contrast:
            Multiplication factor.
        """

        data = self._data.astype(
            np.float32,
        )

        result = (
            data * float(contrast)
            + float(brightness)
        )

        if np.issubdtype(
            self._data.dtype,
            np.integer,
        ):
            info = np.iinfo(self._data.dtype)

            result = np.clip(
                result,
                info.min,
                info.max,
            ).astype(self._data.dtype)

        return self._like(result)

    def gamma(
        self,
        value=1.0,
    ):
        """Apply gamma correction."""

        if value <= 0:
            raise ValueError(
                "Gamma must be greater than zero."
            )

        data = self._data.astype(
            np.float32,
        )

        if np.issubdtype(
            self._data.dtype,
            np.integer,
        ):
            max_value = float(
                np.iinfo(self._data.dtype).max
            )

            normalized = data / max_value

            result = (
                np.power(
                    normalized,
                    value,
                )
                * max_value
            )

            result = np.clip(
                result,
                0,
                max_value,
            ).astype(self._data.dtype)

        else:
            min_value = float(np.min(data))
            max_value = float(np.max(data))

            if max_value <= 1.0 and min_value >= 0.0:
                result = np.power(
                    np.clip(data, 0.0, 1.0),
                    value,
                )
            else:
                normalized = (
                    data - min_value
                ) / max(
                    max_value - min_value,
                    1e-12,
                )

                result = (
                    np.power(
                        normalized,
                        value,
                    )
                    * (
                        max_value
                        - min_value
                    )
                    + min_value
                )

        return self._like(result)

    def stretch_contrast(
        self,
        low=None,
        high=None,
    ):
        """Linearly stretch image contrast."""

        data = self._data.astype(
            np.float32,
        )

        if low is None:
            low = float(np.min(data))

        if high is None:
            high = float(np.max(data))

        if high <= low:
            return self.copy()

        if np.issubdtype(
            self._data.dtype,
            np.integer,
        ):
            out_max = float(
                np.iinfo(self._data.dtype).max
            )
            out_min = float(
                np.iinfo(self._data.dtype).min
            )
        else:
            out_min = 0.0
            out_max = 1.0

        result = (
            (data - low)
            / (high - low)
            * (out_max - out_min)
            + out_min
        )

        result = np.clip(
            result,
            out_min,
            out_max,
        )

        if np.issubdtype(
            self._data.dtype,
            np.integer,
        ):
            result = result.astype(
                self._data.dtype
            )

        return self._like(result)

    def equalize_histogram(self):
        """Histogram equalization."""

        if not self.is_gray:
            gray = self.to_grayscale()
            result = gray.equalize_histogram()
            return result

        result = cv2.equalizeHist(
            self.uint8,
        )

        return self._like(
            result,
            color_order="GRAY",
        )

    def clahe(
        self,
        clip_limit=2.0,
        tile_grid_size=(8, 8),
    ):
        """Apply CLAHE."""

        if not self.is_gray:
            gray = self.to_grayscale()
            return gray.clahe(
                clip_limit=clip_limit,
                tile_grid_size=tile_grid_size,
            )

        clahe = cv2.createCLAHE(
            clipLimit=float(clip_limit),
            tileGridSize=tuple(tile_grid_size),
        )

        result = clahe.apply(
            self.uint8,
        )

        return self._like(
            result,
            color_order="GRAY",
        )