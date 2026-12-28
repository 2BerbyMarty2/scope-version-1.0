"""Tests for the vision package (core/, operations/, detection/, visualization/, pipeline/).

Run from the repository root:   .venv/bin/python -m unittest discover -s vision/tests -t . -v

The library keeps pixels in their own type (uint8 unless told otherwise) and in OpenCV's order (BGR by default),
and its settings are OpenCV's (0..255 thresholds, HSV hue 0..179, and so on). Most tests check a known input
against a known output; the ``..._matches_opencv`` ones check that the wrapper gives what cv2 gives.
"""

from __future__ import annotations

import os
import tempfile
import unittest

import cv2
import numpy as np

from vision import Box, Gradients, ImageProcessor, Letterbox, component_boxes, label_components
from vision.pipeline import _PIPELINE_OPERATIONS


def photo(h: int = 60, w: int = 80, seed: int = 0) -> np.ndarray:
    """A noisy BGR picture."""
    return np.random.default_rng(seed).integers(0, 256, (h, w, 3), dtype=np.uint8)


def two_discs(gap: int = 58) -> np.ndarray:
    """Two discs of radius 30, ``gap`` pixels apart (58: just touching), white on black."""
    canvas = np.zeros((100, 160), np.uint8)
    cv2.circle(canvas, (50, 50), 30, 255, -1)
    cv2.circle(canvas, (50 + gap, 50), 30, 255, -1)
    return canvas


def rectangles() -> np.ndarray:
    """Two white rectangles on black: x 10..40, y 10..30 and x 60..90, y 40..80 (the far edges are exclusive)."""
    canvas = np.zeros((100, 120), np.uint8)
    canvas[10:30, 10:40] = 255
    canvas[40:80, 60:90] = 255
    return canvas


class Core(unittest.TestCase):
    def test_accepts_grey_and_colour(self):
        for arr, order in ((np.zeros((5, 6), np.uint8), "GRAY"), (np.zeros((5, 6, 3), np.uint8), "BGR"),
                           (np.zeros((5, 6, 4), np.uint8), "BGRA"), (np.zeros((5, 6), np.float32), "GRAY")):
            self.assertEqual(ImageProcessor(arr).color_order, order)
        self.assertEqual(ImageProcessor(np.zeros((5, 6, 3), np.uint8), color_order="rgb").color_order, "RGB")
        self.assertEqual(ImageProcessor(np.zeros((5, 6, 3), np.uint8), color_order="HSV").color_order, "HSV")

    def test_a_single_channel_array_is_grey_and_two_dimensional(self):
        p = ImageProcessor(np.zeros((5, 6, 1), np.uint8))
        self.assertEqual((p.shape, p.color_order, p.is_gray), ((5, 6), "GRAY", True))

    def test_a_boolean_mask_becomes_0_and_255(self):
        p = ImageProcessor(np.array([[False, True]]))
        self.assertEqual((p.array.dtype, p.array.tolist()), (np.uint8, [[0, 255]]))
        for op in ("to_rgb", "box_blur", "gaussian_blur", "erode", "resize"):  # OpenCV has no boolean images
            getattr(p, op)(*((4, 4) if op == "resize" else ()))

    def test_four_channels_mean_alpha(self):
        self.assertEqual(ImageProcessor(np.zeros((4, 4, 4), np.uint8)).color_order, "BGRA")
        self.assertEqual(ImageProcessor(np.zeros((4, 4, 4), np.uint8), color_order="RGB").color_order, "RGBA")

    def test_bad_input_says_what_is_wrong(self):
        for arr, order, message in (
            (np.zeros(5), "BGR", "2D"), (np.zeros((2, 2, 2, 3)), "BGR", "2D"), (np.zeros((0, 4)), "BGR", "empty"),
            (np.zeros((4, 4, 2)), "BGR", "3 or 4 channels"), (np.zeros((4, 4, 3)), "RGBA", "needs 4 channels"),
            (np.zeros((4, 4, 4)), "HSV", "needs 3 channels"), (np.zeros((4, 4, 3)), "GRAY", "must be one of"),
        ):
            with self.subTest(shape=arr.shape, order=order):
                with self.assertRaisesRegex(ValueError, message):
                    ImageProcessor(arr, color_order=order)

    def test_sharing_or_copying_the_input(self):
        arr = np.zeros((4, 4, 3), np.uint8)
        shared = ImageProcessor(arr)
        arr[0, 0, 0] = 9
        self.assertEqual(shared.array[0, 0, 0], 9)  # by default the processor uses the array it was given
        arr2 = np.zeros((4, 4, 3), np.uint8)
        owned = ImageProcessor(arr2, copy=True)
        arr2[0, 0, 0] = 9
        self.assertEqual(owned.array[0, 0, 0], 0)
        clone = shared.copy()
        clone.array[1, 1, 1] = 7
        self.assertEqual(shared.array[1, 1, 1], 0)

    def test_every_operation_returns_the_same_class(self):
        class Mine(ImageProcessor):
            pass

        p = Mine(photo())
        for result in (p.gaussian_blur(), p.to_grayscale(), p.resize(10, 10), p.rotate(20), p.draw_boxes([Box(1, 1, 5, 5)]), p.copy()):
            self.assertIsInstance(result, Mine)

    def test_uint8_view_of_other_types(self):
        self.assertEqual(ImageProcessor(np.array([[0, 128, 255]], np.uint8)).uint8.tolist(), [[0, 128, 255]])
        self.assertEqual(ImageProcessor(np.array([[0, 32768, 65535]], np.uint16)).uint8.tolist(), [[0, 127, 255]])  # scaled, not cut off at 255
        self.assertEqual(ImageProcessor(np.array([[0.0, 0.5, 1.0]], np.float32)).uint8.tolist(), [[0, 127, 255]])
        self.assertEqual(ImageProcessor(np.array([[0.0, 100.0, 300.0]], np.float32)).uint8.tolist(), [[0, 100, 255]])  # above 1: taken as 0..255
        self.assertEqual(ImageProcessor(np.array([[np.nan, np.inf, -np.inf]], np.float32)).uint8.tolist(), [[0, 255, 0]])
        self.assertEqual(ImageProcessor(np.array([[-1, 2, 300]], np.int32)).uint8.tolist(), [[0, 2, 255]])  # label images keep their numbers

    def test_float32_view_and_numpy_conversion(self):
        p = ImageProcessor(photo())
        self.assertEqual(p.float32.dtype, np.float32)
        np.testing.assert_array_equal(np.asarray(p), p.array)
        self.assertEqual(np.asarray(p, dtype=np.float64).dtype, np.float64)

    def test_properties_and_repr(self):
        p = ImageProcessor(np.zeros((4, 6, 3), np.uint8))
        self.assertEqual((p.height, p.width, p.channels, p.is_gray), (4, 6, 3, False))
        self.assertEqual(repr(p), "ImageProcessor(shape=(4, 6, 3), dtype=uint8, color_order='BGR')")
        self.assertEqual(ImageProcessor(np.zeros((4, 6), np.uint8)).channels, 1)

    def test_statistics_and_histogram(self):
        p = ImageProcessor(np.array([[0, 100], [100, 200]], np.uint8))
        stats = p.statistics()
        self.assertEqual((stats["min"], stats["max"], stats["mean"], stats["median"], stats["channels"]), (0.0, 200.0, 100.0, 100.0, 1))
        hist = p.histogram()
        self.assertEqual((len(hist), int(hist[0]), int(hist[100]), int(hist[200]), int(hist.sum())), (256, 1, 2, 1, 4))
        self.assertEqual(int(p.histogram(bins=2).tolist()[0]), 3)
        with self.assertRaises(ValueError):
            p.histogram(bins=0)


class Files(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = self.tmp.name

    def path(self, name):
        return os.path.join(self.dir, name)

    def test_round_trip(self):
        img = photo()
        ImageProcessor(img).save(self.path("a.png"))
        back = ImageProcessor.from_file(self.path("a.png"))
        np.testing.assert_array_equal(back.array, img)
        self.assertEqual(back.color_order, "BGR")

    def test_an_rgb_image_is_saved_with_the_right_colours(self):
        red = np.zeros((4, 4, 3), np.uint8)
        red[..., 0] = 255  # red, stored as RGB
        ImageProcessor(red, color_order="RGB").save(self.path("red.png"))
        self.assertEqual(cv2.imread(self.path("red.png"))[0, 0].tolist(), [0, 0, 255])  # cv2 reads BGR: red is 0, 0, 255

    def test_hsv_and_rgba_images_are_saved_as_the_colours_they_hold(self):
        hsv = ImageProcessor(np.full((4, 4, 3), (0, 255, 255), np.uint8), color_order="HSV")  # pure red
        hsv.save(self.path("h.png"))
        self.assertEqual(cv2.imread(self.path("h.png"))[0, 0].tolist(), [0, 0, 255])
        rgba = np.zeros((4, 4, 4), np.uint8)
        rgba[..., 0], rgba[..., 3] = 255, 255
        ImageProcessor(rgba, color_order="RGBA").save(self.path("r.png"))
        self.assertEqual(cv2.imread(self.path("r.png"), cv2.IMREAD_UNCHANGED)[0, 0].tolist(), [0, 0, 255, 255])

    def test_a_float_image_is_saved_scaled_not_black(self):
        ImageProcessor(np.full((4, 4, 3), 0.8, np.float32)).save(self.path("f.png"))
        self.assertEqual(cv2.imread(self.path("f.png"))[0, 0].tolist(), [204, 204, 204])

    def test_a_sixteen_bit_image_keeps_its_depth(self):
        ImageProcessor(np.full((4, 4), 40000, np.uint16)).save(self.path("s.png"))
        self.assertEqual(int(cv2.imread(self.path("s.png"), cv2.IMREAD_UNCHANGED)[0, 0]), 40000)

    def test_transparency_is_read_as_bgra_and_rgb_can_be_asked_for(self):
        cv2.imwrite(self.path("t.png"), np.zeros((4, 4, 4), np.uint8))
        self.assertEqual(ImageProcessor.from_file(self.path("t.png")).color_order, "BGRA")
        self.assertEqual(ImageProcessor.from_file(self.path("t.png"), color_order="RGB").shape, (4, 4, 3))
        self.assertEqual(ImageProcessor.from_file(self.path("t.png"), color_order="RGBA").color_order, "RGBA")

    def test_a_file_read_as_rgb_has_its_channels_swapped_not_just_relabelled(self):
        blue_bgr = np.zeros((4, 4, 3), np.uint8)
        blue_bgr[..., 0] = 255
        cv2.imwrite(self.path("b.png"), blue_bgr)
        self.assertEqual(ImageProcessor.from_file(self.path("b.png"), color_order="RGB").array[0, 0].tolist(), [0, 0, 255])

    def test_grey_files_are_grey(self):
        ImageProcessor(np.full((4, 4), 90, np.uint8)).save(self.path("g.png"))
        p = ImageProcessor.from_file(self.path("g.png"))
        self.assertEqual((p.color_order, p.shape), ("GRAY", (4, 4)))

    def test_quality_and_missing_folders(self):
        img = photo(40, 40)
        ImageProcessor(img).save(self.path("deep/er/a.jpg"), quality=20)
        ImageProcessor(img).save(self.path("b.jpg"), quality=95)
        self.assertLess(os.path.getsize(self.path("deep/er/a.jpg")), os.path.getsize(self.path("b.jpg")))
        ImageProcessor(img).save(self.path("c.webp"), quality=50)
        ImageProcessor(img).save(self.path("d.png"), quality=10)

    def test_errors_say_what_happened(self):
        with self.assertRaises(FileNotFoundError):
            ImageProcessor.from_file(self.path("nope.png"))
        with open(self.path("bad.png"), "wb") as f:
            f.write(b"not an image")
        with self.assertRaisesRegex(ValueError, "Could not read"):
            ImageProcessor.from_file(self.path("bad.png"))
        with self.assertRaises(IOError):
            ImageProcessor(photo()).save(self.path("x.unknownext"))


class Colour(unittest.TestCase):
    def test_grayscale_matches_opencv_whatever_the_order(self):
        bgr = photo()
        expected = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        np.testing.assert_array_equal(ImageProcessor(bgr).to_grayscale().array, expected)
        np.testing.assert_array_equal(ImageProcessor(bgr[..., ::-1].copy(), color_order="RGB").to_grayscale().array, expected)
        bgra = np.dstack([bgr, np.full(bgr.shape[:2], 255, np.uint8)])
        np.testing.assert_array_equal(ImageProcessor(bgra).to_grayscale().array, expected)
        np.testing.assert_array_equal(ImageProcessor(bgra[..., [2, 1, 0, 3]].copy(), color_order="RGBA").to_grayscale().array, expected)
        grey = ImageProcessor(expected)
        np.testing.assert_array_equal(grey.to_grayscale().array, expected)

    def test_rgb_and_bgr_conversions_move_the_channels(self):
        bgr = np.zeros((2, 2, 3), np.uint8)
        bgr[..., 0], bgr[..., 2] = 10, 30  # blue 10, red 30
        p = ImageProcessor(bgr)
        self.assertEqual(p.to_rgb().array[0, 0].tolist(), [30, 0, 10])
        self.assertEqual(p.to_rgb().color_order, "RGB")
        self.assertEqual(p.to_rgb().to_bgr().array[0, 0].tolist(), [10, 0, 30])
        self.assertEqual(p.to_bgr().color_order, "BGR")
        gray = ImageProcessor(np.full((2, 2), 7, np.uint8))
        self.assertEqual(gray.to_rgb().array[0, 0].tolist(), [7, 7, 7])
        self.assertEqual(gray.to_bgr().shape, (2, 2, 3))

    def test_alpha_is_dropped_when_converting_to_three_channels(self):
        bgra = np.zeros((2, 2, 4), np.uint8)
        bgra[..., 0], bgra[..., 3] = 200, 5
        self.assertEqual(ImageProcessor(bgra).to_bgr().array[0, 0].tolist(), [200, 0, 0])
        self.assertEqual(ImageProcessor(bgra).to_rgb().array[0, 0].tolist(), [0, 0, 200])

    def test_hsv_uses_opencvs_8_bit_ranges(self):
        colours = np.array([[[0, 0, 255], [0, 255, 0], [255, 0, 0], [128, 128, 128]]], np.uint8)  # red green blue grey, BGR
        hsv = ImageProcessor(colours).to_hsv()
        self.assertEqual(hsv.color_order, "HSV")
        self.assertEqual(hsv.array[0, :3, 0].tolist(), [0, 60, 120])  # hue 0..179
        self.assertEqual(hsv.array[0, :, 1].tolist(), [255, 255, 255, 0])
        self.assertEqual(hsv.array[0, :, 2].tolist(), [255, 255, 255, 128])
        rgb = ImageProcessor(colours[..., ::-1].copy(), color_order="RGB").to_hsv()
        np.testing.assert_array_equal(rgb.array, hsv.array)

    def test_hsv_and_lab_convert_back_to_the_colours_they_came_from(self):
        bgr = photo()
        # 8 bits is coarse for LAB (and saturated colours suffer most), so it is allowed a larger error.
        for name, tolerance in (("to_hsv", 6), ("to_lab", 25)):
            with self.subTest(name):
                converted = getattr(ImageProcessor(bgr), name)()
                self.assertEqual(converted.color_order, name[3:].upper())
                self.assertLessEqual(np.abs(converted.to_bgr().array.astype(int) - bgr.astype(int)).max(), tolerance)
                self.assertEqual(converted.to_rgb().color_order, "RGB")
                grey = converted.to_grayscale().array.astype(int)
                self.assertLessEqual(np.abs(grey - cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY).astype(int)).max(), tolerance)

    def test_converting_to_the_space_it_is_already_in_keeps_the_pixels(self):
        hsv = ImageProcessor(photo()).to_hsv()
        np.testing.assert_array_equal(hsv.to_hsv().array, hsv.array)
        lab = ImageProcessor(photo()).to_lab()
        np.testing.assert_array_equal(lab.to_lab().array, lab.array)

    def test_hsv_and_lab_of_a_grey_image(self):
        grey = ImageProcessor(np.full((3, 3), 90, np.uint8))
        self.assertEqual(grey.to_hsv().array[0, 0].tolist(), [0, 0, 90])
        self.assertEqual(grey.to_lab().shape, (3, 3, 3))

    def test_color_mask_picks_a_range_of_colours(self):
        img = np.zeros((20, 20, 3), np.uint8)
        img[:] = (40, 160, 50)  # leaf green, BGR
        img[5:10, 5:10] = (30, 30, 220)  # a red mark
        p = ImageProcessor(img)
        green = p.color_mask((35, 50, 50), (85, 255, 255))  # HSV is the default space
        self.assertEqual((green.color_order, green.array.dtype), ("GRAY", np.uint8))
        self.assertEqual(int((green.array > 0).sum()), 400 - 25)
        self.assertTrue((green.array[5:10, 5:10] == 0).all())
        red_bgr = p.color_mask((0, 0, 200), (60, 60, 255), color_space="BGR")
        self.assertEqual(int((red_bgr.array > 0).sum()), 25)
        red_rgb = ImageProcessor(img[..., ::-1].copy(), color_order="RGB").color_mask((200, 0, 0), (255, 60, 60), color_space="rgb")
        np.testing.assert_array_equal(red_rgb.array, red_bgr.array)
        lab = p.color_mask((0, 150, 0), (255, 255, 255), color_space="LAB")  # a above 150 (of 0..255): reddish
        self.assertEqual(int((lab.array > 0).sum()), 25)
        self.assertEqual(len(green.erode(3).bounding_boxes()), 1)  # a mask, so it chains
        with self.assertRaisesRegex(ValueError, "color_space"):
            p.color_mask((0, 0, 0), (1, 1, 1), color_space="cmyk")

    def test_split_channels_follow_the_stored_order(self):
        img = np.zeros((3, 4, 3), np.uint8)
        img[..., 0], img[..., 1], img[..., 2] = 10, 20, 30
        for p, expected in ((ImageProcessor(img), [10, 20, 30]), (ImageProcessor(img, color_order="RGB"), [10, 20, 30])):
            channels = p.split_channels()
            self.assertEqual([int(c.array[0, 0]) for c in channels], expected)
            self.assertTrue(all(c.is_gray and c.shape == (3, 4) for c in channels))
        self.assertEqual(len(ImageProcessor(img[..., 0]).split_channels()), 1)


class Enhancement(unittest.TestCase):
    def test_invert(self):
        self.assertEqual(ImageProcessor(np.array([[0, 100, 255]], np.uint8)).invert().array.tolist(), [[255, 155, 0]])
        np.testing.assert_allclose(ImageProcessor(np.array([[0.0, 0.25, 1.0]], np.float32)).invert().array, [[1.0, 0.75, 0.0]])

    def test_brightness_and_contrast_saturate(self):
        p = ImageProcessor(np.array([[0, 100, 250]], np.uint8))
        self.assertEqual(p.brightness_contrast(brightness=20).array.tolist(), [[20, 120, 255]])
        self.assertEqual(p.brightness_contrast(contrast=2).array.tolist(), [[0, 200, 255]])
        self.assertEqual(p.brightness_contrast(brightness=-50).array.tolist(), [[0, 50, 200]])

    def test_gamma(self):
        p = ImageProcessor(np.array([[0, 64, 255]], np.uint8))
        self.assertEqual(p.gamma(1.0).array.tolist(), [[0, 64, 255]])
        out = p.gamma(2.0).array.tolist()[0]
        self.assertEqual((out[0], out[2]), (0, 255))  # black and white stay put
        self.assertLess(out[1], 64)  # above 1 darkens with this formula
        for bad in (0, -1):
            with self.assertRaises(ValueError):
                p.gamma(bad)

    def test_stretch_contrast(self):
        p = ImageProcessor(np.array([[50, 100, 150]], np.uint8))
        self.assertEqual(p.stretch_contrast().array.tolist(), [[0, 127, 255]])
        self.assertEqual(p.stretch_contrast(low=100, high=150).array.tolist(), [[0, 0, 255]])
        flat = ImageProcessor(np.full((2, 2), 9, np.uint8))
        np.testing.assert_array_equal(flat.stretch_contrast().array, flat.array)  # nothing to stretch

    def test_equalize_and_clahe_match_opencv_and_give_grey(self):
        bgr = photo(64, 80)
        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        low = (gray // 4 + 60).astype(np.uint8)
        np.testing.assert_array_equal(ImageProcessor(low).equalize_histogram().array, cv2.equalizeHist(low))
        np.testing.assert_array_equal(ImageProcessor(bgr).equalize_histogram().array, cv2.equalizeHist(gray))  # colour comes back grey
        theirs = cv2.createCLAHE(2.0, (4, 2)).apply(gray)
        np.testing.assert_array_equal(ImageProcessor(gray).clahe(clip_limit=2.0, tile_grid_size=(4, 2)).array, theirs)
        self.assertTrue(ImageProcessor(bgr).clahe().is_gray)


class Filters(unittest.TestCase):
    def test_blurs_match_opencv(self):
        img = photo()
        p = ImageProcessor(img)
        np.testing.assert_array_equal(p.box_blur(5).array, cv2.blur(img, (5, 5)))
        np.testing.assert_array_equal(p.box_blur((3, 7)).array, cv2.blur(img, (3, 7)))
        np.testing.assert_array_equal(p.gaussian_blur(7, sigma_x=2.0, sigma_y=2.0).array, cv2.GaussianBlur(img, (7, 7), 2.0, sigmaY=2.0))
        np.testing.assert_array_equal(p.median_blur(5).array, cv2.medianBlur(img, 5))
        np.testing.assert_array_equal(p.bilateral_filter(5, 50, 50).array, cv2.bilateralFilter(img, 5, 50, 50))

    def test_kernel_sizes_are_checked(self):
        p = ImageProcessor(photo())
        for call in (lambda: p.gaussian_blur(4), lambda: p.gaussian_blur((5, 4)), lambda: p.median_blur(4), lambda: p.median_blur(1)):
            with self.assertRaises(ValueError):
                call()

    def test_blurs_keep_a_flat_image_flat_and_the_shape(self):
        flat = ImageProcessor(np.full((20, 30, 3), 77, np.uint8))
        for blur in (flat.box_blur(5), flat.gaussian_blur(5), flat.median_blur(3), flat.bilateral_filter(5)):
            np.testing.assert_array_equal(blur.array, flat.array)

    def test_median_removes_speckle_that_a_box_blur_only_smears(self):
        noisy = np.full((30, 30), 100, np.uint8)
        noisy[::7, ::5] = 255
        median_error = np.abs(ImageProcessor(noisy).median_blur(3).array.astype(int) - 100).mean()
        box_error = np.abs(ImageProcessor(noisy).box_blur(3).array.astype(int) - 100).mean()
        self.assertLess(median_error, box_error)

    def test_sharpen_adds_contrast_at_an_edge_and_zero_amount_changes_nothing(self):
        step = np.zeros((20, 20), np.uint8)
        step[:, 10:] = 200
        step[:, :10] = 100
        p = ImageProcessor(step)
        out = p.sharpen(1.0).array.astype(int)
        self.assertLess(out[10, 9], 100)  # the dark side of the edge gets darker
        self.assertGreater(out[10, 10], 200)
        np.testing.assert_array_equal(p.sharpen(0.0).array, step)


class Edges(unittest.TestCase):
    def step(self):
        img = np.zeros((20, 20), np.uint8)
        img[:, 10:] = 255
        return img

    def test_gradients_of_a_step_edge(self):
        g = ImageProcessor(self.step()).gradients()
        self.assertIsInstance(g, Gradients)
        self.assertEqual(g.gx.dtype, np.float32)
        self.assertEqual(float(g.gx[10, 10]), 255 * 4)  # Sobel 3x3: the kernel's positive weights add up to 4
        self.assertEqual(float(g.gy[10, 10]), 0.0)
        np.testing.assert_allclose(g.magnitude, np.hypot(g.gx, g.gy), atol=1e-2)
        self.assertLess(float(g.angle[10, 10]), 1e-3)  # degrees; 0 means brightness grows to the right

    def test_gradient_size_limits(self):
        p = ImageProcessor(photo())
        self.assertEqual(p.gradients(ksize=31).gx.shape, (60, 80))
        for bad in (0, -3, 2, 33):
            with self.assertRaises(ValueError):
                p.gradients(ksize=bad)

    def test_edge_maps_are_grey_8_bit_and_peak_at_the_edge(self):
        p = ImageProcessor(self.step())
        for edge_map in (p.sobel(), p.scharr(), p.prewitt(), p.laplacian()):
            self.assertEqual((edge_map.array.dtype, edge_map.is_gray), (np.uint8, True))
            self.assertEqual(int(edge_map.array.max()), 255)
            self.assertEqual(int(edge_map.array[10, 2]), 0)  # nothing in the flat part
        self.assertEqual(int(p.sobel().array[10, 10]), 255)
        self.assertEqual(int(p.sobel(dx=0, dy=1).array.max()), 0)  # no vertical change to see
        self.assertEqual(int(p.prewitt(dx=0, dy=1).array.max()), 0)

    def test_a_flat_image_has_no_edges_and_no_divide_by_zero(self):
        flat = ImageProcessor(np.full((10, 10), 9, np.uint8))
        for edge_map in (flat.sobel(), flat.scharr(), flat.prewitt(), flat.laplacian(), flat.canny()):
            self.assertEqual(int(edge_map.array.max()), 0)

    def test_canny_matches_opencv(self):
        img = photo(90, 120)
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        np.testing.assert_array_equal(ImageProcessor(img).canny(60, 150).array, cv2.Canny(gray, 60, 150))
        np.testing.assert_array_equal(ImageProcessor(img).canny(60, 150, aperture_size=5, l2_gradient=True).array,
                                      cv2.Canny(gray, 60, 150, apertureSize=5, L2gradient=True))

    def test_canny_traces_a_rectangle(self):
        edges = ImageProcessor(rectangles()).canny(50, 150).array
        ys, xs = np.nonzero(edges)
        self.assertTrue(xs.min() >= 9 and xs.max() <= 90 and ys.min() >= 9 and ys.max() <= 80)
        self.assertGreater(len(xs), 100)
        self.assertEqual(int(edges[20, 25]), 0)  # inside a rectangle

    def test_laplacian_needs_an_odd_size(self):
        for bad in (0, 2, -1):
            with self.assertRaises(ValueError):
                ImageProcessor(photo()).laplacian(ksize=bad)


class Thresholds(unittest.TestCase):
    def test_threshold_is_in_pixel_values(self):
        p = ImageProcessor(np.array([[10, 127, 128, 250]], np.uint8))
        self.assertEqual(p.threshold().array.tolist(), [[0, 0, 255, 255]])
        self.assertEqual(p.threshold(200).array.tolist(), [[0, 0, 0, 255]])
        self.assertEqual(p.threshold(200, method=cv2.THRESH_BINARY_INV).array.tolist(), [[255, 255, 255, 0]])
        self.assertEqual(p.threshold(200, max_value=7).array.tolist(), [[0, 0, 0, 7]])
        self.assertTrue(p.threshold().is_gray)

    def test_otsu_splits_two_groups(self):
        img = np.concatenate([np.full((20, 20), 40), np.full((20, 20), 200)], axis=1).astype(np.uint8)
        img = np.clip(img + np.random.default_rng(0).normal(0, 5, img.shape), 0, 255).astype(np.uint8)
        p = ImageProcessor(img)
        self.assertTrue(img[:, :20].max() <= p.otsu_value() < img[:, 20:].min())
        mask = p.otsu().array
        self.assertTrue((mask[:, :20] == 0).all() and (mask[:, 20:] == 255).all())
        inverse = p.otsu(inverse=True).array
        self.assertTrue((inverse[:, :20] == 255).all() and (inverse[:, 20:] == 0).all())

    def test_otsu_matches_opencv(self):
        gray = cv2.cvtColor(photo(), cv2.COLOR_BGR2GRAY)
        level, mask = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        self.assertEqual(ImageProcessor(gray).otsu_value(), level)
        np.testing.assert_array_equal(ImageProcessor(gray).otsu().array, mask)

    def test_adaptive_threshold_matches_opencv_and_checks_its_block_size(self):
        gray = cv2.cvtColor(photo(), cv2.COLOR_BGR2GRAY)
        np.testing.assert_array_equal(
            ImageProcessor(gray).adaptive_threshold(block_size=15, constant=4).array,
            cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 15, 4))
        for bad in (1, 4, 0):
            with self.assertRaises(ValueError):
                ImageProcessor(gray).adaptive_threshold(block_size=bad)


class Morphology(unittest.TestCase):
    def test_erode_and_dilate_match_opencv(self):
        gray = cv2.cvtColor(photo(), cv2.COLOR_BGR2GRAY)
        for shape, code in (("rect", cv2.MORPH_RECT), ("cross", cv2.MORPH_CROSS), ("ellipse", cv2.MORPH_ELLIPSE)):
            kernel = cv2.getStructuringElement(code, (5, 5))
            with self.subTest(shape):
                np.testing.assert_array_equal(ImageProcessor(gray).erode(5, shape=shape).array, cv2.erode(gray, kernel))
                np.testing.assert_array_equal(ImageProcessor(gray).dilate(5, shape=shape, iterations=2).array, cv2.dilate(gray, kernel, iterations=2))

    def test_shapes_of_the_structuring_element(self):
        dot = np.zeros((11, 11), np.uint8)
        dot[5, 5] = 255
        for shape, expected in (("rect", 25), ("cross", 9), ("ellipse", 17)):
            self.assertEqual(int((ImageProcessor(dot).dilate(5, shape=shape).array > 0).sum()), expected)
        self.assertEqual(int((ImageProcessor(dot).dilate((3, 5)).array > 0).sum()), 15)  # 3 wide, 5 tall
        for bad in (lambda: ImageProcessor(dot).dilate(4), lambda: ImageProcessor(dot).dilate(0), lambda: ImageProcessor(dot).dilate((3, 4)),
                    lambda: ImageProcessor(dot).dilate(3, shape="star")):
            with self.assertRaises(ValueError):
                bad()

    def test_a_shape_touching_the_border_is_not_eroded_away_from_it(self):
        full = np.full((10, 10), 255, np.uint8)
        self.assertTrue((ImageProcessor(full).erode(5).array == 255).all())

    def test_opening_removes_specks_and_closing_fills_holes(self):
        img = np.zeros((30, 30), np.uint8)
        img[5:25, 5:25] = 255
        img[2, 2] = 255  # a speck
        img[14, 14] = 0  # a hole
        self.assertEqual(int(ImageProcessor(img).opening(3).array[2, 2]), 0)
        self.assertEqual(int(ImageProcessor(img).closing(3).array[14, 14]), 255)
        self.assertEqual(int(ImageProcessor(img).opening(3).array[10, 10]), 255)

    def test_morphological_gradient_outlines(self):
        img = np.zeros((20, 20), np.uint8)
        img[5:15, 5:15] = 255
        outline = ImageProcessor(img).morph_gradient(3).array
        self.assertEqual(int(outline[10, 10]), 0)  # the inside
        self.assertEqual(int(outline[5, 10]), 255)  # the edge

    def test_colour_images_are_morphed_per_channel(self):
        img = photo()
        np.testing.assert_array_equal(ImageProcessor(img).erode(3).array, cv2.erode(img, np.ones((3, 3), np.uint8)))

    def test_fill_holes(self):
        ring = np.zeros((20, 20), np.uint8)
        ring[5:15, 5:15] = 255
        ring[8:11, 8:11] = 0
        self.assertEqual(int((ImageProcessor(ring).fill_holes().array > 0).sum()), 100)

    def test_fill_holes_when_the_shape_touches_the_corner(self):
        # (0, 0) is part of the shape here. Flooding from it used to fill the whole picture.
        corner = np.zeros((20, 20), np.uint8)
        corner[0:8, 0:8] = 255
        corner[2:5, 2:5] = 0
        filled = ImageProcessor(corner).fill_holes().array
        self.assertEqual(int((filled > 0).sum()), 64)
        self.assertEqual(int(filled[15, 15]), 0)

    def test_fill_holes_leaves_background_that_reaches_the_edge(self):
        wall = np.zeros((20, 20), np.uint8)
        wall[:, 10] = 255  # splits the picture in two; neither side is a hole
        self.assertEqual(int((ImageProcessor(wall).fill_holes().array > 0).sum()), 20)
        cup = np.zeros((20, 20), np.uint8)
        cup[5:15, 5:15] = 255
        cup[6:14, 6:14] = 0
        cup[5, 8:12] = 0  # a gap in the wall: the inside is open, so it is not a hole
        self.assertEqual(int((ImageProcessor(cup).fill_holes().array > 0).sum()), int((cup > 0).sum()))

    def test_fill_holes_works_on_diagonal_gaps_like_four_connectivity(self):
        ring = np.zeros((9, 9), np.uint8)
        cv2.rectangle(ring, (2, 2), (6, 6), 255, 1)
        ring[2, 2] = 0  # a corner missing: touching diagonally, so still closed for the background's 4-connectivity
        self.assertGreater(int((ImageProcessor(ring).fill_holes().array > 0).sum()), int((ring > 0).sum()))


class Detection(unittest.TestCase):
    def test_connected_components(self):
        num_labels, labels, stats, centroids = ImageProcessor(rectangles()).connected_components()
        self.assertEqual(num_labels, 3)  # the background counts as label 0
        self.assertEqual(labels.shape, (100, 120))
        self.assertEqual(int(stats[1, cv2.CC_STAT_AREA]) + int(stats[2, cv2.CC_STAT_AREA]), 20 * 30 + 40 * 30)

    def test_connectivity_decides_whether_a_corner_touches(self):
        m = np.zeros((5, 5), np.uint8)
        m[1, 1] = m[2, 2] = 255
        self.assertEqual(ImageProcessor(m).connected_components(connectivity=8)[0], 2)
        self.assertEqual(ImageProcessor(m).connected_components(connectivity=4)[0], 3)
        for bad in (0, 6):
            with self.assertRaises(ValueError):
                ImageProcessor(m).connected_components(connectivity=bad)

    def test_label_components_takes_a_boolean_or_any_type_of_mask(self):
        m = np.zeros((6, 6), bool)
        m[1:3, 1:3] = True
        self.assertEqual(label_components(m)[0], 2)
        self.assertEqual(label_components(m.astype(np.float32))[0], 2)

    def test_bounding_boxes_have_exclusive_far_edges(self):
        boxes = sorted(ImageProcessor(rectangles()).bounding_boxes(), key=lambda b: b.x1)
        self.assertEqual([b.xyxy for b in boxes], [(10, 10, 40, 30), (60, 40, 90, 80)])
        self.assertEqual([b.area for b in boxes], [600, 1200])
        region = rectangles()[boxes[0].y1:boxes[0].y2, boxes[0].x1:boxes[0].x2]
        self.assertTrue((region == 255).all())  # image[y1:y2, x1:x2] is exactly the shape
        self.assertEqual(component_boxes(rectangles())[0].xyxy, boxes[0].xyxy)

    def test_min_area_drops_specks(self):
        img = rectangles()
        img[95, 5] = 255
        self.assertEqual(len(ImageProcessor(img).bounding_boxes()), 3)
        self.assertEqual(len(ImageProcessor(img).bounding_boxes(min_area=10)), 2)

    def test_remove_small_objects(self):
        img = rectangles()
        img[95, 5:8] = 255
        out = ImageProcessor(img).remove_small_objects(min_area=100)
        self.assertEqual((out.array.dtype, out.is_gray), (np.uint8, True))
        self.assertEqual(int(out.array[95, 5]), 0)
        self.assertEqual(int((out.array > 0).sum()), 600 + 1200)
        self.assertEqual(int((ImageProcessor(img).remove_small_objects(min_area=1).array > 0).sum()), 600 + 1200 + 3)

    def test_remove_small_objects_is_quick_on_a_speckled_mask(self):
        noise = (np.random.default_rng(0).random((640, 640)) > 0.75).astype(np.uint8) * 255  # about 25,000 pieces
        out = ImageProcessor(noise).remove_small_objects(min_area=3).array
        expected = np.zeros_like(noise)
        n, labels, stats, _ = cv2.connectedComponentsWithStats(noise, connectivity=8)
        for label in range(1, n):
            if stats[label, cv2.CC_STAT_AREA] >= 3:
                expected[labels == label] = 255
        np.testing.assert_array_equal(out, expected)

    def test_candidate_boxes_find_bright_things_and_invert_finds_dark_ones(self):
        boxes = sorted(ImageProcessor(rectangles()).candidate_boxes(min_area=10), key=lambda b: b.x1)
        self.assertEqual([b.xyxy for b in boxes], [(10, 10, 40, 30), (60, 40, 90, 80)])
        dark = ImageProcessor(255 - rectangles())
        self.assertEqual(sorted(b.xyxy for b in dark.candidate_boxes(min_area=10, invert=True)), [(10, 10, 40, 30), (60, 40, 90, 80)])
        given = ImageProcessor(rectangles()).candidate_boxes(min_area=10, threshold=100)
        self.assertEqual(len(given), 2)
        given_inverse = ImageProcessor(255 - rectangles()).candidate_boxes(min_area=10, threshold=100, invert=True)
        self.assertEqual(len(given_inverse), 2)

    def test_candidate_boxes_size_limits(self):
        self.assertEqual(len(ImageProcessor(rectangles()).candidate_boxes(min_area=700)), 1)
        self.assertEqual(len(ImageProcessor(rectangles()).candidate_boxes(min_area=10, max_area=700)), 1)
        self.assertEqual(ImageProcessor(np.zeros((30, 30), np.uint8)).candidate_boxes(), [])

    def test_filter_boxes(self):
        boxes = [Box(0, 0, 10, 10), Box(0, 0, 50, 4), Box(0, 0, 5, 50)]
        p = ImageProcessor(photo())
        self.assertEqual(p.filter_boxes(boxes, min_width=6), boxes[:2])
        self.assertEqual(p.filter_boxes(boxes, min_height=6), [boxes[0], boxes[2]])
        self.assertEqual(p.filter_boxes(boxes, min_area=150), [boxes[1], boxes[2]])
        self.assertEqual(p.filter_boxes(boxes, max_area=100), [boxes[0]])

    def test_non_max_suppression(self):
        p = ImageProcessor(photo())
        boxes = [Box(0, 0, 10, 10), Box(1, 1, 11, 11), Box(50, 50, 60, 60)]
        self.assertEqual(p.non_max_suppression(boxes, [0.5, 0.9, 0.7]), [boxes[1], boxes[2]])  # the better of the two overlapping boxes stays
        self.assertEqual(len(p.non_max_suppression(boxes, iou_threshold=1.0)), 3)  # nothing counts as too similar
        self.assertEqual(p.non_max_suppression([]), [])
        for bad in (lambda: p.non_max_suppression(boxes, [0.1]), lambda: p.non_max_suppression(boxes, iou_threshold=2)):
            with self.assertRaises(ValueError):
                bad()

    def test_box_helpers(self):
        b = Box(10, 20, 50, 60)
        self.assertEqual((b.width, b.height, b.center, b.xywh), (40, 40, (30.0, 40.0), (10, 20, 40, 40)))
        self.assertEqual(b.to_yolo(100, 200), (0.3, 0.2, 0.4, 0.2))
        self.assertEqual(b.iou(b), 1.0)
        self.assertEqual(b.iou(Box(100, 100, 110, 110)), 0.0)
        self.assertAlmostEqual(b.iou(Box(30, 20, 70, 60)), 0.333, places=3)
        self.assertEqual(Box(5, 5, 3, 3).width, 0)  # never negative

    def test_watershed_splits_touching_discs(self):
        p = ImageProcessor(two_discs(58))
        self.assertEqual(p.connected_components()[0], 2)  # one object to connected components (plus the background)
        labels = p.watershed().array
        self.assertEqual(labels.dtype, np.int32)
        self.assertNotEqual(labels[50, 50], labels[50, 108])
        self.assertGreater(labels[50, 50], 1)
        self.assertGreater(labels[50, 108], 1)
        self.assertEqual(labels[10, 80], 1)  # background is 1; -1 marks the lines where objects meet
        self.assertIn(-1, labels)

    def test_watershed_mask_is_the_objects_only(self):
        mask = ImageProcessor(two_discs(58)).watershed_mask()
        self.assertEqual((mask.array.dtype, set(np.unique(mask.array).tolist())), (np.uint8, {0, 255}))
        self.assertEqual(int(mask.array[50, 50]), 255)
        self.assertEqual(int(mask.array[5, 5]), 0)
        self.assertEqual(int(mask.array[50, 79]), 0)  # the line between the two discs

    def test_watershed_distance_ratio_decides_how_readily_blobs_split(self):
        merged = ImageProcessor(two_discs(45))
        for ratio, objects in ((0.5, 1), (0.9, 2)):
            labels = merged.watershed(distance_ratio=ratio).array
            self.assertEqual(len(set(np.unique(labels).tolist()) - {-1, 1}), objects)

    def test_watershed_checks_its_ratio_and_copes_with_nothing_to_find(self):
        for bad in (0, 1, 2.0, -1):
            with self.assertRaises(ValueError):
                ImageProcessor(two_discs()).watershed(distance_ratio=bad)
        blank = ImageProcessor(np.zeros((20, 30), np.uint8)).watershed().array
        self.assertEqual((blank.dtype, np.unique(blank).tolist()), (np.int32, [1]))  # all background, as in a normal result
        self.assertEqual(int(ImageProcessor(np.zeros((20, 30), np.uint8)).watershed_mask().array.max()), 0)


class Geometry(unittest.TestCase):
    def test_resize(self):
        img = photo()
        self.assertEqual(ImageProcessor(img).resize(40, 30).shape, (30, 40, 3))
        np.testing.assert_array_equal(ImageProcessor(img).resize(40, 30, interpolation=cv2.INTER_AREA).array, cv2.resize(img, (40, 30), interpolation=cv2.INTER_AREA))
        self.assertEqual(ImageProcessor(img[..., 0]).resize(10, 10).shape, (10, 10))
        for bad in ((0, 5), (5, 0), (-1, 5)):
            with self.assertRaises(ValueError):
                ImageProcessor(img).resize(*bad)

    def test_letterbox_keeps_the_shape_and_says_where_things_went(self):
        wide = np.full((50, 100, 3), 200, np.uint8)
        out, info = ImageProcessor(wide).letterbox((64, 64))
        self.assertEqual(out.shape, (64, 64, 3))
        self.assertIsInstance(info, Letterbox)
        self.assertEqual((info.scale, info.pad_left, info.pad_top, info.original_size, info.canvas_size), (0.64, 0, 16, (100, 50), (64, 64)))
        self.assertEqual(out.array[0, 0].tolist(), [114, 114, 114])  # padding
        self.assertEqual(out.array[32, 32].tolist(), [200, 200, 200])  # the picture
        x, y = info.to_canvas(50.0, 25.0)
        self.assertEqual((x, y), (32.0, 32.0))
        self.assertEqual(info.to_original(x, y), (50.0, 25.0))
        self.assertEqual(info.to_original(0, 16), (0.0, 0.0))

    def test_letterbox_options_and_grey_images(self):
        out, info = ImageProcessor(np.full((50, 100), 200, np.uint8)).letterbox((64, 64), color=0, center=False)
        self.assertEqual((out.shape, info.pad_top, int(out.array[63, 0]), int(out.array[0, 0])), ((64, 64), 0, 0, 200))
        out, info = ImageProcessor(np.zeros((30, 30, 3), np.uint8)).letterbox((60, 40))  # width, height
        self.assertEqual((out.shape, info.pad_left, info.pad_top), ((40, 60, 3), 10, 0))
        with self.assertRaises(ValueError):
            ImageProcessor(photo()).letterbox((0, 10))

    def test_letterbox_padding_adds_up_for_awkward_sizes(self):
        for w, h in ((101, 37), (3, 200), (999, 1)):
            out, info = ImageProcessor(np.zeros((h, w, 3), np.uint8)).letterbox((64, 64))
            self.assertEqual(out.shape, (64, 64, 3))

    def test_crop(self):
        img = np.arange(6 * 8 * 3, dtype=np.uint8).reshape(6, 8, 3)
        p = ImageProcessor(img)
        np.testing.assert_array_equal(p.crop(2, 1, 5, 4).array, img[1:4, 2:5])
        self.assertEqual(p.crop(-5, -5, 100, 100).shape, (6, 8, 3))  # clamped to the picture
        with self.assertRaises(ValueError):
            p.crop(5, 1, 5, 4)
        with self.assertRaises(ValueError):
            p.crop(20, 1, 30, 4)  # entirely outside
        with self.assertRaisesRegex(ValueError, "outside"):
            p.crop(-5, 1, 6, 4, clamp=False)  # would otherwise slice from the far end
        with self.assertRaisesRegex(ValueError, "outside"):
            p.crop(0, 0, 9, 4, clamp=False)
        self.assertEqual(p.crop(0, 0, 8, 6, clamp=False).shape, (6, 8, 3))
        cropped = p.crop(0, 0, 3, 3)
        cropped.array[0, 0, 0] = 99
        self.assertNotEqual(img[0, 0, 0], 99)  # a copy
        view = p.crop(0, 0, 3, 3, copy=False)
        view.array[0, 0, 0] = 99
        self.assertEqual(img[0, 0, 0], 99)  # a view, as asked

    def test_pad(self):
        p = ImageProcessor(np.full((4, 5, 3), 9, np.uint8))
        padded = p.pad(1, 2, 3, 4, value=200)
        self.assertEqual(padded.shape, (7, 12, 3))
        self.assertEqual(padded.array[0, 0].tolist(), [200, 200, 200])
        self.assertEqual(padded.array[1, 3].tolist(), [9, 9, 9])
        self.assertEqual(p.pad(1, 1, 1, 1, value=(1, 2, 3)).array[0, 0].tolist(), [1, 2, 3])
        self.assertEqual(p.pad(0, 0, 2, 0, border_type=cv2.BORDER_REPLICATE).array[0, 0].tolist(), [9, 9, 9])
        self.assertEqual(ImageProcessor(np.zeros((4, 4), np.uint8)).pad(1, 1, 1, 1, value=5).array[0, 0], 5)
        with self.assertRaises(ValueError):
            p.pad(-1, 0, 0, 0)

    def test_flips_and_quarter_turns(self):
        img = np.arange(6 * 8 * 3, dtype=np.uint8).reshape(6, 8, 3)
        p = ImageProcessor(img)
        np.testing.assert_array_equal(p.flip_horizontal().array, img[:, ::-1])
        np.testing.assert_array_equal(p.flip_vertical().array, img[::-1])
        for k in (1, 2, 3, 4, 5, -1):
            np.testing.assert_array_equal(p.rotate90(k).array, np.rot90(img, k % 4))
        self.assertEqual(p.rotate90(1).shape, (8, 6, 3))

    def test_rotate_by_a_quarter_turn_is_exact(self):
        square = photo(31, 31)
        np.testing.assert_array_equal(ImageProcessor(square).rotate(90, expand=False).array, np.rot90(square))
        np.testing.assert_array_equal(ImageProcessor(square).rotate(-90, expand=False).array, np.rot90(square, -1))
        np.testing.assert_array_equal(ImageProcessor(square).rotate(180, expand=False).array, np.rot90(square, 2))
        np.testing.assert_array_equal(ImageProcessor(square).rotate(0).array, square)
        wide = photo(20, 50, seed=4)
        turned = ImageProcessor(wide).rotate(90)  # expand is on by default
        self.assertEqual(turned.shape, (50, 20, 3))
        np.testing.assert_array_equal(turned.array, np.rot90(wide))

    def test_rotate_size_and_fill(self):
        wide = photo(20, 50)
        self.assertEqual(ImageProcessor(wide).rotate(30, expand=False).shape, (20, 50, 3))
        self.assertEqual(ImageProcessor(wide).rotate(45).shape, (50, 50, 3))  # the canvas grows to hold it all
        white = ImageProcessor(np.full((21, 21), 255, np.uint8))
        self.assertEqual(int(white.rotate(45, expand=False).array[0, 0]), 0)
        self.assertEqual(int(white.rotate(45, expand=False, border_value=99).array[0, 0]), 99)
        self.assertEqual(int(white.rotate(45, expand=False).array[10, 10]), 255)
        mask = np.zeros((40, 40), np.uint8)
        mask[10:30, 10:30] = 255
        self.assertLessEqual(set(np.unique(ImageProcessor(mask).rotate(30, interpolation=cv2.INTER_NEAREST).array).tolist()), {0, 255})

    def test_model_input(self):
        img = np.zeros((20, 40, 3), np.uint8)
        img[..., 0], img[..., 2] = 255, 51  # BGR: blue 255, red 51
        x = ImageProcessor(img).to_model_input(size=16)
        self.assertEqual((x.shape, x.dtype), ((3, 16, 16), np.float32))
        np.testing.assert_allclose(x[:, 0, 0], [0.2, 0.0, 1.0], atol=1e-6)  # RGB, scaled to 0..1
        self.assertEqual(ImageProcessor(img).to_model_input(size=(16, 8)).shape, (3, 8, 16))  # (width, height)
        self.assertEqual(ImageProcessor(img).to_model_input().shape, (3, 20, 40))  # no size: as it is
        self.assertEqual(ImageProcessor(img).to_model_input(channels_first=False, size=8).shape, (8, 8, 3))
        raw = ImageProcessor(img).to_model_input(normalize=False, size=8, dtype=np.float64)
        self.assertEqual((raw.dtype, float(raw.max())), (np.float64, 255.0))
        self.assertEqual(ImageProcessor(np.zeros((6, 6), np.uint8)).to_model_input().shape, (3, 6, 6))  # grey is repeated across three channels


class Drawing(unittest.TestCase):
    def test_draw_boxes_stays_inside_the_far_edges(self):
        canvas = np.zeros((20, 20, 3), np.uint8)
        out = ImageProcessor(canvas).draw_boxes([Box(2, 2, 10, 10)], thickness=1, color=(0, 255, 0))
        drawn = out.array.any(axis=2)
        ys, xs = np.nonzero(drawn)
        self.assertEqual((xs.min(), xs.max(), ys.min(), ys.max()), (2, 9, 2, 9))  # x2 and y2 are exclusive
        self.assertEqual(out.array[2, 5].tolist(), [0, 255, 0])
        self.assertEqual(out.array[5, 5].tolist(), [0, 0, 0])  # the inside is left alone
        self.assertEqual(int(canvas.max()), 0)  # the picture it was called on is not touched

    def test_draw_boxes_on_grey_float_and_16_bit_pictures(self):
        for arr in (np.zeros((20, 20), np.uint8), np.zeros((20, 20, 3), np.float32), np.zeros((20, 20, 3), np.uint16)):
            out = ImageProcessor(arr).draw_boxes([Box(2, 2, 10, 10)])
            self.assertEqual((out.array.dtype, out.array.shape, int(out.array.max())), (np.uint8, (20, 20, 3), 255))

    def test_draw_boxes_labels(self):
        out = ImageProcessor(np.zeros((40, 60, 3), np.uint8)).draw_boxes([Box(5, 15, 30, 35)], labels=["dog"])
        self.assertGreater(int(out.array[6:16, 5:30].any(axis=2).sum()), 0)  # a filled tag above the box
        with self.assertRaisesRegex(ValueError, "same length"):
            ImageProcessor(photo()).draw_boxes([Box(1, 1, 5, 5)], labels=[])

    def test_overlay(self):
        base = ImageProcessor(np.full((10, 10, 3), 100, np.uint8))
        top = np.full((10, 10, 3), 200, np.uint8)
        self.assertEqual(base.overlay(top, alpha=0.0).array[0, 0].tolist(), [100, 100, 100])
        self.assertEqual(base.overlay(top, alpha=1.0).array[0, 0].tolist(), [200, 200, 200])
        self.assertEqual(base.overlay(top).array[0, 0].tolist(), [150, 150, 150])
        self.assertEqual(base.overlay(ImageProcessor(top)).array[0, 0].tolist(), [150, 150, 150])
        self.assertEqual(base.overlay(np.full((10, 10), 200, np.uint8)).array[0, 0].tolist(), [150, 150, 150])  # a grey mask
        self.assertEqual(base.overlay(np.ones((10, 10), np.float32)).shape, (10, 10, 3))  # another type is fine
        rgb_top = ImageProcessor(np.dstack([np.full((10, 10), 200, np.uint8), np.zeros((10, 10), np.uint8), np.zeros((10, 10), np.uint8)]), color_order="RGB")
        self.assertEqual(base.overlay(rgb_top, alpha=1.0).array[0, 0].tolist(), [0, 0, 200])  # red, in BGR
        for bad in (lambda: base.overlay(np.zeros((5, 5, 3), np.uint8)), lambda: base.overlay(top, alpha=1.5)):
            with self.assertRaises(ValueError):
                bad()

    def test_points_and_contours(self):
        base = ImageProcessor(np.zeros((30, 30, 3), np.uint8))
        out = base.draw_points([(10, 10), (20.4, 5.6)], radius=2, color=(0, 0, 255))
        self.assertEqual(out.array[10, 10].tolist(), [0, 0, 255])
        contour = np.array([[[5, 5]], [[25, 5]], [[25, 25]], [[5, 25]]], np.int32)
        outlined = base.draw_contours([contour], thickness=1)
        self.assertEqual(outlined.array[5, 15].tolist(), [0, 255, 0])
        self.assertEqual(outlined.array[15, 15].tolist(), [0, 0, 0])


class Pipeline(unittest.TestCase):
    def test_apply_runs_one_named_operation(self):
        p = ImageProcessor(photo())
        np.testing.assert_array_equal(p.apply("gaussian_blur", ksize=5).array, p.gaussian_blur(5).array)
        np.testing.assert_array_equal(p.apply(" Grayscale ").array, p.to_grayscale().array)  # case and spaces don't matter
        self.assertEqual(p.apply("crop", 1, 2, 11, 12).shape, (10, 10, 3))

    def test_a_pipeline_as_tuples(self):
        p = ImageProcessor(photo())
        out = p.apply_pipeline([("grayscale", {}), ("gaussian_blur", {"ksize": 5}), ("otsu", {}), ("dilate", {"ksize": 3})])
        np.testing.assert_array_equal(out.array, p.to_grayscale().gaussian_blur(5).otsu().dilate(3).array)
        self.assertEqual(p.apply_pipeline([("crop", (1, 2, 11, 12), {})]).shape, (10, 10, 3))
        self.assertEqual(p.apply_pipeline(["grayscale", "otsu"]).array.dtype, np.uint8)  # bare names
        np.testing.assert_array_equal(p.apply_pipeline([]).array, p.array)

    def test_a_pipeline_from_json(self):
        import json

        steps = json.loads('["grayscale", ["gaussian_blur", {"ksize": 5}], {"op": "canny", "threshold1": 50, "threshold2": 120}, ["crop", [0, 0, 20, 20], {}]]')
        p = ImageProcessor(photo())
        out = p.apply_pipeline(steps)
        expected = p.to_grayscale().gaussian_blur(5).canny(50, 120).crop(0, 0, 20, 20)
        np.testing.assert_array_equal(out.array, expected.array)

    def test_bad_steps_are_explained(self):
        p = ImageProcessor(photo())
        for step, error, message in (
            ("blur_it", ValueError, "Unknown operation 'blur_it'.*Available operations"), ({"ksize": 3}, ValueError, "'op'"),
            (("a", "b", "c", "d"), ValueError, "operation, kwargs"), (5, TypeError, "strings, tuples, lists or dicts"),
        ):
            with self.subTest(step=step):
                with self.assertRaisesRegex(error, message):
                    p.apply_pipeline([step])

    def test_boxes_can_end_a_pipeline_but_not_be_followed(self):
        p = ImageProcessor(rectangles())
        boxes = p.apply_pipeline([("threshold", {"value": 100}), "candidate_boxes"])
        self.assertEqual(len(boxes), 2)
        with self.assertRaisesRegex(TypeError, "so no step can follow it"):
            p.apply_pipeline(["candidate_boxes", "otsu"])

    def test_an_operation_that_returns_extra_information_can_be_chained(self):
        out = ImageProcessor(photo(50, 100)).apply_pipeline([("letterbox", ((64, 64),), {}), "grayscale"])
        self.assertEqual(out.shape, (64, 64))

    def test_a_step_can_be_a_mask_from_a_colour_range(self):
        img = np.zeros((10, 10, 3), np.uint8)
        img[:5] = (40, 160, 50)
        out = ImageProcessor(img).apply_pipeline([("color_mask", ([35, 50, 50], [85, 255, 255]), {})])
        self.assertEqual(int((out.array > 0).sum()), 50)

    def test_every_listed_operation_is_a_real_method(self):
        for name, method in _PIPELINE_OPERATIONS.items():
            with self.subTest(name):
                self.assertTrue(callable(getattr(ImageProcessor, method, None)), f"{name} -> {method} does not exist")
        self.assertEqual(ImageProcessor.available_operations(), sorted(_PIPELINE_OPERATIONS))

    def test_every_operation_that_takes_no_arguments_runs(self):
        needs = {"resize": (30, 20), "crop": (0, 0, 10, 10), "pad": (1, 1, 1, 1), "letterbox": ((32, 32),), "rotate": (20,),
                 "color_mask": ((0, 0, 0), (179, 255, 255)), "draw_boxes": ([Box(1, 1, 5, 5)],), "overlay": (photo(),)}
        p = ImageProcessor(photo())
        for name in ImageProcessor.available_operations():
            with self.subTest(name):
                p.apply(name, *needs.get(name, ()))


class Structure(unittest.TestCase):
    def test_no_method_is_defined_in_two_mixins(self):
        # Two copies means the one earlier in the MRO silently wins and the other is dead code.
        seen: dict[str, str] = {}
        for cls in ImageProcessor.__mro__[1:]:
            if cls is object:
                continue
            for name in vars(cls):
                if name.startswith("__"):
                    continue
                self.assertNotIn(name, seen, f"{name} is defined in both {seen.get(name)} and {cls.__name__}")
                seen[name] = cls.__name__

    def test_the_public_names_are_importable(self):
        import vision

        for name in vision.__all__:
            self.assertTrue(hasattr(vision, name), name)

    def test_methods_never_change_the_picture_they_are_called_on(self):
        original = photo()
        p = ImageProcessor(original.copy())
        needs = {"resize": (30, 20), "crop": (0, 0, 10, 10), "pad": (1, 1, 1, 1), "letterbox": ((32, 32),), "rotate": (20,),
                 "color_mask": ((0, 0, 0), (179, 255, 255)), "draw_boxes": ([Box(1, 1, 5, 5)],), "overlay": (photo(seed=3),)}
        for name in ImageProcessor.available_operations():
            p.apply(name, *needs.get(name, ()))
        np.testing.assert_array_equal(p.array, original)


if __name__ == "__main__":
    unittest.main()
