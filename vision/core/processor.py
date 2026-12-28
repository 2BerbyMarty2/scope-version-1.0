from __future__ import annotations

from pathlib import Path
from typing import Any, Iterable, Optional

import cv2
import numpy as np

from .types import Box

_COLOR_ORDERS = ("BGR", "RGB", "BGRA", "RGBA", "HSV", "LAB")

# What has to happen to the pixels so that cv2.imwrite (which expects BGR, BGRA or one channel) writes the right colours.
_FOR_WRITING = {
    "RGB": cv2.COLOR_RGB2BGR,
    "RGBA": cv2.COLOR_RGBA2BGRA,
    "HSV": cv2.COLOR_HSV2BGR,
    "LAB": cv2.COLOR_LAB2BGR,
}


class ImageProcessor:
    """
    Core image container.

    This class is responsible for:
    - storing image data
    - loading images
    - saving images
    - basic image information
    - array conversion
    - copying
    - basic statistics

    Image-processing operations such as color conversion,
    filtering, morphology, edge detection, etc. can be added
    through separate mixins/modules later.
    """

    def __init__(
        self,
        image: np.ndarray,
        *,
        color_order: str = "BGR",
        copy: bool = False,
    ) -> None:
        self._init(
            image,
            color_order=color_order,
            copy=copy,
        )

    # ------------------------------------------------------------------
    # Internal initialization
    # ------------------------------------------------------------------

    def _init(
        self,
        image: np.ndarray,
        *,
        color_order: str = "BGR",
        copy: bool = False,
    ) -> None:
        if not isinstance(image, np.ndarray):
            image = np.asarray(image)

        if image.ndim not in (2, 3):
            raise ValueError(
                "Image must be a 2D grayscale array "
                "or a 3D color array."
            )

        if image.size == 0:
            raise ValueError("Image cannot be empty.")

        if image.dtype == np.bool_:
            # OpenCV has no boolean images: a mask becomes 0 / 255.
            image = image.astype(np.uint8) * 255

        color_order = color_order.upper()

        if image.ndim == 3 and image.shape[2] == 1:
            image = image[:, :, 0]

        if image.ndim == 2:
            color_order = "GRAY"

        else:
            channels = image.shape[2]

            if channels not in (3, 4):
                raise ValueError(
                    "Color images must have 3 or 4 channels "
                    "(or 1, which is grayscale)."
                )

            # Four channels means there is an alpha channel.
            if channels == 4 and color_order in ("BGR", "RGB"):
                color_order += "A"

            if color_order not in _COLOR_ORDERS:
                raise ValueError(
                    "color_order must be one of: "
                    + ", ".join(_COLOR_ORDERS)
                    + "."
                )

            expected = 4 if color_order in ("BGRA", "RGBA") else 3

            if channels != expected:
                raise ValueError(
                    f"color_order {color_order} needs "
                    f"{expected} channels, but the image has "
                    f"{channels}."
                )

        self._data = image.copy() if copy else image
        self._color_order = color_order

    # ------------------------------------------------------------------
    # Internal wrappers
    # ------------------------------------------------------------------

    def _wrap(
        self,
        data: np.ndarray,
        *,
        color_order: Optional[str] = None,
    ) -> "ImageProcessor":
        """
        Create another ImageProcessor using the same class.

        Subclasses/mixins can override this behavior if needed.
        """

        if color_order is None:
            color_order = self._color_order

        return self.__class__(
            data,
            color_order=color_order,
        )

    def _like(
        self,
        data: np.ndarray,
        *,
        color_order: Optional[str] = None,
    ) -> "ImageProcessor":
        """Alias for _wrap()."""

        return self._wrap(
            data,
            color_order=color_order,
        )

    # ------------------------------------------------------------------
    # File I/O
    # ------------------------------------------------------------------

    @classmethod
    def from_file(
        cls,
        path: str | Path,
        *,
        color_order: str = "BGR",
        flags: int = cv2.IMREAD_UNCHANGED,
    ) -> "ImageProcessor":
        """
        Load an image from disk.
        """

        path = Path(path)

        if not path.exists():
            raise FileNotFoundError(
                f"Image file does not exist: {path}"
            )

        data = cv2.imread(
            str(path),
            flags,
        )

        if data is None:
            raise ValueError(
                f"Could not read image: {path}"
            )

        # OpenCV always reads BGR (or BGRA when there is transparency).
        wanted = color_order.upper()

        if data.ndim == 2:
            return cls(data)

        native = "BGRA" if data.shape[2] == 4 else "BGR"

        if wanted == "RGB":
            code = (
                cv2.COLOR_BGRA2RGB
                if native == "BGRA"
                else cv2.COLOR_BGR2RGB
            )

            return cls(
                cv2.cvtColor(data, code),
                color_order="RGB",
            )

        if wanted == "RGBA":
            code = (
                cv2.COLOR_BGRA2RGBA
                if native == "BGRA"
                else cv2.COLOR_BGR2RGBA
            )

            return cls(
                cv2.cvtColor(data, code),
                color_order="RGBA",
            )

        return cls(
            data,
            color_order=native,
        )

    def save(
        self,
        path: str | Path,
        *,
        quality: Optional[int] = None,
    ) -> bool:
        """
        Save the image to disk.

        Returns True when OpenCV successfully writes the file.
        """

        path = Path(path)

        path.parent.mkdir(
            parents=True,
            exist_ok=True,
        )

        params: list[int] = []

        suffix = path.suffix.lower()

        if quality is not None:
            quality = int(np.clip(quality, 0, 100))

            if suffix in (".jpg", ".jpeg"):
                params = [
                    cv2.IMWRITE_JPEG_QUALITY,
                    quality,
                ]

            elif suffix == ".webp":
                params = [
                    cv2.IMWRITE_WEBP_QUALITY,
                    quality,
                ]

            elif suffix == ".png":
                compression = int(
                    round(
                        9 * (1 - quality / 100)
                    )
                )

                params = [
                    cv2.IMWRITE_PNG_COMPRESSION,
                    compression,
                ]

        data = self._data

        if data.dtype not in (np.uint8, np.uint16):
            # PNG and JPEG hold 8 or 16 bits; a float image would come out nearly black.
            data = self.uint8

        if self._color_order in _FOR_WRITING:
            data = cv2.cvtColor(
                data,
                _FOR_WRITING[self._color_order],
            )

        try:
            success = cv2.imwrite(
                str(path),
                data,
                params,
            )

        except cv2.error as error:
            # OpenCV raises, rather than returning False, for a file
            # extension it has no writer for (or none at all).
            raise IOError(
                f"Could not save image: {path} "
                f"({suffix or 'no file extension'} is not "
                "a format OpenCV can write)"
            ) from error

        if not success:
            raise IOError(
                f"Could not save image: {path}"
            )

        return True

    # ------------------------------------------------------------------
    # Properties
    # ------------------------------------------------------------------

    @property
    def shape(self) -> tuple[int, ...]:
        """Return image shape."""

        return self._data.shape

    @property
    def height(self) -> int:
        """Image height in pixels."""

        return self._data.shape[0]

    @property
    def width(self) -> int:
        """Image width in pixels."""

        return self._data.shape[1]

    @property
    def channels(self) -> int:
        """Number of image channels."""

        if self._data.ndim == 2:
            return 1

        return self._data.shape[2]

    @property
    def is_gray(self) -> bool:
        """Whether the image is grayscale."""

        return (
            self._data.ndim == 2
            or self.channels == 1
            or self._color_order == "GRAY"
        )

    @property
    def color_order(self) -> str:
        """Current image color ordering."""

        return self._color_order

    @property
    def float32(self) -> np.ndarray:
        """Return image as float32."""

        return self._data.astype(
            np.float32,
            copy=False,
        )

    @property
    def uint8(self) -> np.ndarray:
        """Return image as uint8."""

        if self._data.dtype == np.uint8:
            return self._data

        data = self._data

        if data.dtype.kind == "u":
            # uint16 (or wider) uses its whole range: scale it down, don't cut it off at 255.
            data = data.astype(np.float64) * (
                255.0 / np.iinfo(data.dtype).max
            )

        elif np.issubdtype(
            data.dtype,
            np.floating,
        ):
            if data.size > 0:
                min_value = float(np.nanmin(data))
                max_value = float(np.nanmax(data))

                if 0.0 <= min_value and max_value <= 1.0:
                    data = data * 255.0

        data = np.nan_to_num(
            data,
            nan=0.0,
            posinf=255.0,
            neginf=0.0,
        )

        return np.clip(
            data,
            0,
            255,
        ).astype(np.uint8)

    @property
    def array(self) -> np.ndarray:
        """Return the underlying NumPy array."""

        return self._data

    # ------------------------------------------------------------------
    # NumPy integration
    # ------------------------------------------------------------------

    def __array__(
        self,
        dtype: Optional[np.dtype] = None,
    ) -> np.ndarray:
        """
        Allow ImageProcessor to behave like a NumPy array.

        Example:
            np.asarray(image)
        """

        if dtype is None:
            return self._data

        return self._data.astype(
            dtype,
            copy=False,
        )

    # ------------------------------------------------------------------
    # Copying
    # ------------------------------------------------------------------

    def copy(self) -> "ImageProcessor":
        """Return an independent copy."""

        return self.__class__(
            self._data.copy(),
            color_order=self._color_order,
        )

    # ------------------------------------------------------------------
    # Representation
    # ------------------------------------------------------------------

    def __repr__(self) -> str:
        return (
            f"{self.__class__.__name__}("
            f"shape={self.shape}, "
            f"dtype={self._data.dtype}, "
            f"color_order='{self._color_order}'"
            f")"
        )

    # ------------------------------------------------------------------
    # Statistics
    # ------------------------------------------------------------------

    def statistics(self) -> dict[str, Any]:
        """
        Return basic image statistics.
        """

        data = self._data.astype(
            np.float64,
            copy=False,
        )

        return {
            "shape": self.shape,
            "dtype": str(self._data.dtype),
            "channels": self.channels,
            "color_order": self._color_order,
            "min": float(np.min(data)),
            "max": float(np.max(data)),
            "mean": float(np.mean(data)),
            "std": float(np.std(data)),
            "median": float(np.median(data)),
        }

    def histogram(
        self,
        *,
        bins: int = 256,
        range: Optional[tuple[float, float]] = None,
    ) -> np.ndarray:
        """
        Calculate a histogram.

        For color images the channels are flattened together.
        """

        if bins <= 0:
            raise ValueError(
                "bins must be greater than zero."
            )

        data = self._data.reshape(-1)

        if range is None:
            if np.issubdtype(
                self._data.dtype,
                np.integer,
            ):
                info = np.iinfo(self._data.dtype)
                range = (
                    float(info.min),
                    float(info.max) + 1,
                )
            else:
                min_value = float(np.min(data))
                max_value = float(np.max(data))

                if min_value == max_value:
                    max_value = min_value + 1.0

                range = (
                    min_value,
                    max_value,
                )

        hist, _ = np.histogram(
            data,
            bins=bins,
            range=range,
        )

        return hist

    # ------------------------------------------------------------------
    # Validation helpers
    # ------------------------------------------------------------------

    def _validate_same_size(
        self,
        other: np.ndarray,
    ) -> None:
        """Validate that another array has the same image size."""

        if not isinstance(other, np.ndarray):
            other = np.asarray(other)

        if other.shape[:2] != self._data.shape[:2]:
            raise ValueError(
                "Images must have the same height and width."
            )

    # ------------------------------------------------------------------
    # Mask helper
    # ------------------------------------------------------------------

    def _mask_result(
        self,
        mask: np.ndarray,
    ) -> "ImageProcessor":
        """
        Apply a binary mask to the image.

        This helper is intentionally kept in core because
        several future operation modules may use it.
        """

        if mask.dtype != np.uint8:
            mask = np.where(
                mask > 0,
                255,
                0,
            ).astype(np.uint8)

        self._validate_same_size(mask)

        result = cv2.bitwise_and(
            self._data,
            self._data,
            mask=mask,
        )

        return self._like(result)