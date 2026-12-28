from __future__ import annotations

import cv2
import numpy as np

from ..core.types import Letterbox


class GeometryMixin:
    """Resize, crop, padding, rotation and model-input geometry."""

    def resize(
        self,
        width,
        height,
        *,
        interpolation=cv2.INTER_LINEAR,
    ):
        if width <= 0 or height <= 0:
            raise ValueError(
                "width and height must be positive."
            )

        result = cv2.resize(
            self._data,
            (int(width), int(height)),
            interpolation=interpolation,
        )

        return self._like(result)

    def letterbox_layout(
        self,
        canvas_size,
        *,
        center=True,
    ):
        """Where letterbox puts the picture: scale, width, height, left, top."""

        canvas_width, canvas_height = map(
            int,
            canvas_size,
        )

        if canvas_width <= 0 or canvas_height <= 0:
            raise ValueError(
                "canvas_size must contain positive dimensions."
            )

        scale = min(
            canvas_width / self.width,
            canvas_height / self.height,
        )

        new_width = max(
            1,
            int(round(self.width * scale)),
        )

        new_height = max(
            1,
            int(round(self.height * scale)),
        )

        left = (canvas_width - new_width) // 2 if center else 0
        top = (canvas_height - new_height) // 2 if center else 0

        return scale, new_width, new_height, left, top

    def letterbox(
        self,
        canvas_size,
        *,
        color=114,
        interpolation=cv2.INTER_LINEAR,
        center=True,
    ):
        """
        Resize while preserving aspect ratio and pad to canvas size.

        canvas_size:
            (width, height)
        """

        canvas_width, canvas_height = map(
            int,
            canvas_size,
        )

        scale, new_width, new_height, left, top = self.letterbox_layout(
            canvas_size,
            center=center,
        )

        right = canvas_width - new_width - left
        bottom = canvas_height - new_height - top

        resized = cv2.resize(
            self._data,
            (new_width, new_height),
            interpolation=interpolation,
        )

        if self._data.ndim == 2:
            border_value = color
        else:
            border_value = [color] * self.channels

        result = cv2.copyMakeBorder(
            resized,
            top,
            bottom,
            left,
            right,
            cv2.BORDER_CONSTANT,
            value=border_value,
        )

        info = Letterbox(
            scale=float(scale),
            pad_left=int(left),
            pad_top=int(top),
            original_size=(
                self.width,
                self.height,
            ),
            canvas_size=(
                canvas_width,
                canvas_height,
            ),
        )

        return self._like(result), info

    def crop(
        self,
        x1,
        y1,
        x2,
        y2,
        *,
        clamp=True,
        copy=True,
    ):
        x1 = int(x1)
        y1 = int(y1)
        x2 = int(x2)
        y2 = int(y2)

        if clamp:
            x1 = max(0, min(x1, self.width))
            y1 = max(0, min(y1, self.height))
            x2 = max(0, min(x2, self.width))
            y2 = max(0, min(y2, self.height))

        if not clamp and (
            x1 < 0
            or y1 < 0
            or x2 > self.width
            or y2 > self.height
        ):
            # Without this, a negative x1 would slice from the far end.
            raise ValueError(
                "Crop box is outside the image."
            )

        if x2 <= x1 or y2 <= y1:
            raise ValueError(
                "Invalid crop coordinates."
            )

        result = self._data[
            y1:y2,
            x1:x2,
        ]

        if copy:
            result = result.copy()

        return self._like(result)

    def pad(
        self,
        top,
        bottom,
        left,
        right,
        *,
        value=0,
        border_type=cv2.BORDER_CONSTANT,
    ):
        top = int(top)
        bottom = int(bottom)
        left = int(left)
        right = int(right)

        if min(
            top,
            bottom,
            left,
            right,
        ) < 0:
            raise ValueError(
                "Padding values cannot be negative."
            )

        if self._data.ndim == 2:
            border_value = value
        else:
            if np.isscalar(value):
                border_value = [value] * self.channels
            else:
                border_value = value

        result = cv2.copyMakeBorder(
            self._data,
            top,
            bottom,
            left,
            right,
            border_type,
            value=border_value,
        )

        return self._like(result)

    def flip_horizontal(self):
        result = cv2.flip(
            self._data,
            1,
        )

        return self._like(result)

    def flip_vertical(self):
        result = cv2.flip(
            self._data,
            0,
        )

        return self._like(result)

    def rotate90(
        self,
        k=1,
    ):
        k = int(k) % 4

        if k == 0:
            return self.copy()

        result = np.rot90(
            self._data,
            k=k,
        ).copy()

        return self._like(result)

    def rotation_layout(
        self,
        angle,
        *,
        center=None,
        scale=1.0,
        expand=True,
    ):
        """The matrix rotate uses, and the (width, height) it gives."""

        if center is None:
            # The middle of the picture in pixel coordinates: pixel 0 is
            # centred on 0, so the middle of a width-pixel row is
            # (width - 1) / 2. With width / 2 the picture is shifted by
            # half a pixel and a quarter turn is not exact.
            center = (
                (self.width - 1) / 2.0,
                (self.height - 1) / 2.0,
            )

        matrix = cv2.getRotationMatrix2D(
            center,
            float(angle),
            float(scale),
        )

        if expand:
            cos = abs(matrix[0, 0])
            sin = abs(matrix[0, 1])

            # Round up (less a hair of float error), so no edge is cut off.
            new_width = int(
                np.ceil(
                    self.height * sin
                    + self.width * cos
                    - 1e-6
                )
            )

            new_height = int(
                np.ceil(
                    self.height * cos
                    + self.width * sin
                    - 1e-6
                )
            )

            matrix[0, 2] += (
                (new_width - 1) / 2
                - center[0]
            )

            matrix[1, 2] += (
                (new_height - 1) / 2
                - center[1]
            )

        else:
            new_width = self.width
            new_height = self.height

        return matrix, (new_width, new_height)

    def rotate(
        self,
        angle,
        *,
        center=None,
        scale=1.0,
        expand=True,
        interpolation=cv2.INTER_LINEAR,
        border_mode=cv2.BORDER_CONSTANT,
        border_value=0,
    ):
        matrix, size = self.rotation_layout(
            angle,
            center=center,
            scale=scale,
            expand=expand,
        )

        result = cv2.warpAffine(
            self._data,
            matrix,
            size,
            flags=interpolation,
            borderMode=border_mode,
            borderValue=border_value,
        )

        return self._like(result)

    def to_model_input(
        self,
        *,
        size=None,
        normalize=True,
        channels_first=True,
        dtype=np.float32,
    ):
        """
        Prepare image for a neural-network model.

        Returns:
            NumPy array ready for model input.
        """

        image = self

        if size is not None:
            if isinstance(size, int):
                size = (size, size)

            image = image.resize(
                int(size[0]),
                int(size[1]),
            )

        image = image.to_rgb()

        data = image.array.astype(
            dtype,
            copy=False,
        )

        if normalize:
            data = data / 255.0

        if channels_first:
            data = np.transpose(
                data,
                (2, 0, 1),
            )

        return data