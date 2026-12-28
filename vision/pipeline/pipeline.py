from __future__ import annotations

from typing import Any


_PIPELINE_OPERATIONS = {
    "grayscale": "to_grayscale",
    "rgb": "to_rgb",
    "bgr": "to_bgr",
    "hsv": "to_hsv",
    "lab": "to_lab",

    "invert": "invert",
    "brightness_contrast": "brightness_contrast",
    "gamma": "gamma",
    "stretch_contrast": "stretch_contrast",
    "equalize_histogram": "equalize_histogram",
    "clahe": "clahe",

    "box_blur": "box_blur",
    "gaussian_blur": "gaussian_blur",
    "median_blur": "median_blur",
    "bilateral_filter": "bilateral_filter",
    "sharpen": "sharpen",

    "sobel": "sobel",
    "scharr": "scharr",
    "prewitt": "prewitt",
    "laplacian": "laplacian",
    "canny": "canny",

    "threshold": "threshold",
    "otsu": "otsu",
    "adaptive_threshold": "adaptive_threshold",
    "color_mask": "color_mask",

    "erode": "erode",
    "dilate": "dilate",
    "opening": "opening",
    "closing": "closing",
    "morph_gradient": "morph_gradient",
    "remove_small_objects": "remove_small_objects",
    "fill_holes": "fill_holes",

    "resize": "resize",
    "letterbox": "letterbox",
    "crop": "crop",
    "pad": "pad",
    "flip_horizontal": "flip_horizontal",
    "flip_vertical": "flip_vertical",
    "rotate90": "rotate90",
    "rotate": "rotate",

    "candidate_boxes": "candidate_boxes",
    "watershed": "watershed",
    "watershed_mask": "watershed_mask",

    "draw_boxes": "draw_boxes",
    "overlay": "overlay",
}


class PipelineMixin:
    """Pipeline execution for ImageProcessor."""

    @classmethod
    def available_operations(cls) -> list[str]:
        """Return names of supported pipeline operations."""

        return sorted(
            _PIPELINE_OPERATIONS.keys()
        )

    def apply(
        self,
        operation: str,
        *args,
        **kwargs,
    ):
        """
        Apply a single named operation.
        """

        operation = operation.lower().strip()

        if operation not in _PIPELINE_OPERATIONS:
            available = ", ".join(
                self.available_operations()
            )

            raise ValueError(
                f"Unknown operation '{operation}'. "
                f"Available operations: {available}"
            )

        method_name = _PIPELINE_OPERATIONS[
            operation
        ]

        method = getattr(
            self,
            method_name,
            None,
        )

        if method is None:
            raise AttributeError(
                f"Operation '{operation}' requires "
                f"method '{method_name}', but that "
                f"method is not available."
            )

        return method(
            *args,
            **kwargs,
        )

    @staticmethod
    def _parse_step(operation):
        """
        Turn one pipeline step into (name, args, kwargs).

        A step is a name, a (name, kwargs) or (name, args, kwargs)
        tuple or list (a list is what JSON gives), or a dict with the
        name under "op" and the keyword arguments beside it.
        """

        if isinstance(operation, str):
            return operation, (), {}

        if isinstance(operation, dict):
            kwargs = dict(operation)

            if "op" not in kwargs:
                raise ValueError(
                    "A dict step needs an 'op' naming "
                    f"the operation: {operation!r}"
                )

            return kwargs.pop("op"), (), kwargs

        if isinstance(operation, (tuple, list)):
            if len(operation) == 2:
                name, kwargs = operation

                return name, (), kwargs

            if len(operation) == 3:
                name, args, kwargs = operation

                return name, tuple(args), kwargs

            raise ValueError(
                "A pipeline tuple must be "
                "(operation, kwargs) or "
                "(operation, args, kwargs)."
            )

        raise TypeError(
            "Pipeline operations must be strings, "
            "tuples, lists or dicts."
        )

    def apply_pipeline(
        self,
        operations,
    ):
        """
        Apply multiple operations sequentially.

        Example:

            image.apply_pipeline([
                ("grayscale", {}),
                ("gaussian_blur", {"ksize": 5}),
                ("otsu", {}),
            ])

        The same steps can arrive as JSON, as lists or dicts:

            [["gaussian_blur", {"ksize": 5}], {"op": "otsu"}]

        An operation that gives back something other than an image
        (candidate_boxes gives boxes) can only be the last step, and
        what it gives back is returned as it is.
        """

        current = self

        operations = list(operations)

        for position, operation in enumerate(operations):
            name, args, kwargs = self._parse_step(
                operation
            )

            result = current.apply(
                name,
                *args,
                **kwargs,
            )

            # Some operations, such as letterbox,
            # return additional metadata.
            if isinstance(result, tuple):
                result = result[0]

            is_last = position == len(operations) - 1

            if not hasattr(result, "apply_pipeline"):
                if is_last:
                    return result

                raise TypeError(
                    f"'{name}' gives back "
                    f"{type(result).__name__}, not an image, "
                    "so no step can follow it."
                )

            current = result

        return current
