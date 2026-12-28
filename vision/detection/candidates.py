from __future__ import annotations

import cv2
import numpy as np

from ..core.types import Box


class CandidateMixin:
    """Candidate object detection operations."""

    def candidate_boxes(
        self,
        *,
        min_area: int = 100,
        max_area: int | None = None,
        threshold: int | None = None,
        invert: bool = False,
        connectivity: int = 8,
    ) -> list[Box]:
        """
        Detect candidate objects using connected components.

        The image is converted to grayscale and thresholded
        before extracting connected components.
        """

        gray = self.to_grayscale().uint8

        if threshold is None:
            _, mask = cv2.threshold(
                gray,
                0,
                255,
                cv2.THRESH_BINARY
                + cv2.THRESH_OTSU,
            )
        else:
            threshold_type = (
                cv2.THRESH_BINARY_INV
                if invert
                else cv2.THRESH_BINARY
            )

            _, mask = cv2.threshold(
                gray,
                threshold,
                255,
                threshold_type,
            )

        if invert and threshold is None:
            mask = cv2.bitwise_not(mask)

        (
            num_labels,
            _,
            stats,
            _,
        ) = cv2.connectedComponentsWithStats(
            mask,
            connectivity=connectivity,
        )

        boxes: list[Box] = []

        for label in range(1, num_labels):
            x = int(
                stats[label, cv2.CC_STAT_LEFT]
            )
            y = int(
                stats[label, cv2.CC_STAT_TOP]
            )
            width = int(
                stats[label, cv2.CC_STAT_WIDTH]
            )
            height = int(
                stats[label, cv2.CC_STAT_HEIGHT]
            )
            area = int(
                stats[label, cv2.CC_STAT_AREA]
            )

            if area < min_area:
                continue

            if (
                max_area is not None
                and area > max_area
            ):
                continue

            boxes.append(
                Box(
                    x1=x,
                    y1=y,
                    x2=x + width,
                    y2=y + height,
                    area=area,
                )
            )

        return boxes

    def filter_boxes(
        self,
        boxes: list[Box],
        *,
        min_width: int = 0,
        min_height: int = 0,
        min_area: int = 0,
        max_area: int | None = None,
    ) -> list[Box]:
        """Filter candidate boxes by geometry."""

        result = []

        for box in boxes:
            if box.width < min_width:
                continue

            if box.height < min_height:
                continue

            area = box.width * box.height

            if area < min_area:
                continue

            if (
                max_area is not None
                and area > max_area
            ):
                continue

            result.append(box)

        return result

    def non_max_suppression(
        self,
        boxes: list[Box],
        scores: list[float] | None = None,
        *,
        iou_threshold: float = 0.5,
    ) -> list[Box]:
        """
        Apply non-maximum suppression to boxes.

        If scores are not supplied, larger boxes are preferred.
        """

        if not boxes:
            return []

        if not 0 <= iou_threshold <= 1:
            raise ValueError(
                "iou_threshold must be between 0 and 1."
            )

        if scores is None:
            scores = [
                float(box.width * box.height)
                for box in boxes
            ]

        if len(scores) != len(boxes):
            raise ValueError(
                "scores and boxes must have the same length."
            )

        order = np.argsort(
            np.asarray(scores)
        )[::-1]

        keep: list[Box] = []

        while len(order) > 0:
            index = int(order[0])

            current = boxes[index]
            keep.append(current)

            remaining = []

            for other_index in order[1:]:
                other = boxes[int(other_index)]

                if (
                    current.iou(other)
                    <= iou_threshold
                ):
                    remaining.append(
                        int(other_index)
                    )

            order = np.asarray(
                remaining,
                dtype=np.int64,
            )

        return keep