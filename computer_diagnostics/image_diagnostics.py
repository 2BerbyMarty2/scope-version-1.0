import os
import statistics
import time
import warnings
from pathlib import Path

from .optional_import import try_import
from .status import Unavailable


class ImageDiagnostics:
    """OpenCV, PyTorch, image benchmarks and dataset diagnostics."""

    def opencv_info(self, include_build=False):
        """
        OpenCV's version and how it is set up to run. The build
        information is a 7 KB block of text, so it is only included
        with include_build.
        """

        cv2, problem = try_import("cv2")

        if problem:

            return problem

        result = {

            "installed":
                True,

            "version":
                cv2.__version__,
        }

        try:

            result["threads"] = cv2.getNumThreads()

            result["optimized"] = cv2.useOptimized()

            result["opencl"] = cv2.ocl.haveOpenCL()

        except Exception as error:

            result["error"] = (
                f"{type(error).__name__}: {error}"
            )

        if include_build:

            result["build_information"] = (
                cv2.getBuildInformation()
            )

        return result

    def pytorch_info(self):

        torch, problem = try_import("torch")

        if problem:

            return problem

        result = {

            "installed":
                True,

            "version":
                torch.__version__,
        }

        try:

            result["cuda_available"] = (
                torch.cuda.is_available()
            )

            result["cuda_version"] = (
                torch.version.cuda
            )

            result["cuda_device_count"] = (
                torch.cuda.device_count()
            )

            if hasattr(
                torch.backends,
                "mps"
            ):

                result["mps"] = {

                    "built":
                        torch.backends.mps.is_built(),

                    "available":
                        torch.backends.mps.is_available(),
                }

        except Exception as error:

            # Keep what was read before the failure.
            result["error"] = (
                f"{type(error).__name__}: {error}"
            )

        return result

    def benchmark(
        self,
        width=1920,
        height=1080,
        iterations=10
    ):
        """
        Time a few OpenCV steps on a fixed picture (the same one every
        time). Each step runs once first, to warm up, and is then timed
        iterations times; the median is the figure to trust, because one
        slow run (the computer was busy) moves the average.
        """

        if iterations < 1:

            raise ValueError("iterations must be at least 1")

        cv2, problem = try_import("cv2")

        if problem:

            raise Unavailable(
                problem.get(
                    "error",
                    "OpenCV is not installed"
                )
            )

        import numpy as np

        # Soft texture, like a photo, and the same on every run.
        noise = np.random.default_rng(0).integers(
            0,
            256,
            (height, width, 3),
            dtype=np.uint8,
        )

        image = cv2.GaussianBlur(noise, (0, 0), 3)

        image = cv2.normalize(
            image,
            None,
            0,
            255,
            cv2.NORM_MINMAX
        )

        results = {}

        def run_benchmark(name, function):

            function()  # warm up: the first call sets up threads and caches

            times = []

            for _ in range(iterations):

                start = time.perf_counter()

                function()

                times.append(
                    time.perf_counter()
                    - start
                )

            median = statistics.median(times)

            results[name] = {

                "total_seconds":
                    round(
                        sum(times),
                        6
                    ),

                "average_seconds":
                    round(
                        sum(times) / len(times),
                        6
                    ),

                "median_seconds":
                    round(
                        median,
                        6
                    ),

                "best_seconds":
                    round(
                        min(times),
                        6
                    ),

                "operations_per_second":
                    round(
                        1 / median,
                        2
                    )
                    if median > 0
                    else None,
            }

        run_benchmark(
            "grayscale",
            lambda:
                cv2.cvtColor(
                    image,
                    cv2.COLOR_BGR2GRAY
                )
        )

        run_benchmark(
            "resize",
            lambda:
                cv2.resize(
                    image,
                    (
                        width // 2,
                        height // 2
                    )
                )
        )

        run_benchmark(
            "gaussian_blur",
            lambda:
                cv2.GaussianBlur(
                    image,
                    (5, 5),
                    0
                )
        )

        run_benchmark(
            "canny",
            lambda:
                cv2.Canny(
                    cv2.cvtColor(
                        image,
                        cv2.COLOR_BGR2GRAY
                    ),
                    100,
                    200
                )
        )

        run_benchmark(
            "numpy_mean",
            lambda:
                np.mean(
                    image,
                    axis=(0, 1)
                )
        )

        return {

            "resolution":
                [width, height],

            "iterations":
                iterations,

            "threads":
                cv2.getNumThreads(),

            "results":
                results,
        }

    def inference_benchmark(
        self,
        image_size=640,
        runs=10,
        budget_seconds=15.0
    ):
        """
        Time a real model on this computer: YOLO11n (with random weights,
        since only the speed matters) run by Ultralytics, the software
        S.C.O.P.E. runs its models with, on the processor and on the
        graphics card if PyTorch can use one (CUDA or Apple's MPS).

        Each device runs twice to warm up and is then timed up to `runs`
        times, but no longer than budget_seconds (a slow computer would
        otherwise take minutes). The median is the figure to use.
        effective_gflops is what the model's own arithmetic (its GFLOPs,
        billions of operations for one picture) comes to per second: divide
        another model's GFLOPs by it to estimate that model's time.

        This loads the processor and graphics card for several seconds and
        imports PyTorch and Ultralytics, so the full report only runs it
        when asked to.
        """

        if runs < 1:

            raise ValueError("runs must be at least 1")

        # Importing Ultralytics looks up two internet hosts (an "am I
        # online" check) unless told not to. Nothing here needs the network.
        os.environ["YOLO_OFFLINE"] = "true"

        torch, problem = try_import("torch")

        if problem:

            raise Unavailable(
                "PyTorch is not installed"
                if not problem.get("installed", True)
                else problem.get("error", "PyTorch fails to start")
            )

        _, problem = try_import("ultralytics")

        if problem:

            raise Unavailable(
                "Ultralytics is not installed"
                if not problem.get("installed", True)
                else problem.get("error", "Ultralytics fails to start")
            )

        import numpy as np

        with warnings.catch_warnings():

            warnings.simplefilter("ignore")

            from ultralytics import YOLO
            from ultralytics.utils.torch_utils import get_flops

            # Built from the configuration Ultralytics ships with: no
            # weights are downloaded.
            model = YOLO("yolo11n.yaml")

            try:

                gflops = round(
                    float(
                        get_flops(
                            model.model,
                            imgsz=image_size
                        )
                    ),
                    2
                )

            except Exception:

                gflops = None

        image = np.random.default_rng(0).integers(
            0,
            256,
            (image_size, image_size, 3),
            dtype=np.uint8,
        )

        devices = [("cpu", "Processor")]

        if torch.cuda.is_available():

            devices.append((
                "cuda",
                torch.cuda.get_device_name(0),
            ))

        elif (
            getattr(torch.backends, "mps", None)
            and torch.backends.mps.is_available()
        ):

            devices.append(("mps", "Apple GPU"))

        results = []

        for device, name in devices:

            entry = {
                "device": device,
                "name": name,
            }

            try:

                with warnings.catch_warnings():

                    warnings.simplefilter("ignore")

                    def predict():

                        model.predict(
                            image,
                            device=device,
                            imgsz=image_size,
                            verbose=False,
                        )

                    predict()
                    predict()

                    times = []

                    started = time.perf_counter()

                    while (
                        len(times) < runs
                        and (
                            len(times) < 3
                            or time.perf_counter() - started
                            < budget_seconds
                        )
                    ):

                        begin = time.perf_counter()

                        predict()

                        times.append(
                            time.perf_counter() - begin
                        )

                median = statistics.median(times)

                entry.update({

                    "runs":
                        len(times),

                    "median_ms":
                        round(median * 1000, 2),

                    "best_ms":
                        round(min(times) * 1000, 2),

                    "effective_gflops":
                        round(gflops / median, 1)
                        if gflops and median > 0
                        else None,
                })

            except Exception as error:

                entry["error"] = (
                    f"{type(error).__name__}: {error}"
                )

            results.append(entry)

        return {

            "model": "yolo11n",

            "weights":
                "random: only the speed is measured",

            "image_size":
                image_size,

            "model_gflops":
                gflops,

            "torch_threads":
                torch.get_num_threads(),

            "devices":
                results,
        }

    def dataset_info(
        self,
        directory,
        recursive=True,
        decode=True,
        max_examples=10
    ):
        """
        Count the images in a directory and check that they can be read.

        With decode=True (the default) every image is decoded in full, so
        a truncated or corrupt file is found; that is slow on a large
        dataset. With decode=False only the header is read, which gives
        the size but does not notice a file that is cut short.

        readable and unreadable are None when Pillow is not installed,
        because then nothing was opened.
        """

        directory = Path(directory)

        if not directory.exists():

            return {

                "exists":
                    False,

                "error":
                    "Directory does not exist",
            }

        if not directory.is_dir():

            return {

                "exists":
                    True,

                "error":
                    "Not a directory",
            }

        extensions = {

            ".jpg",
            ".jpeg",
            ".png",
            ".bmp",
            ".tif",
            ".tiff",
            ".webp",
            ".gif",
        }

        files = (
            directory.rglob("*")
            if recursive
            else directory.glob("*")
        )

        images = [

            path

            for path in files

            if path.is_file()
            and path.suffix.lower()
            in extensions
        ]

        Image, problem = try_import("PIL.Image")

        result = {

            "directory":
                str(directory.resolve()),

            "image_count":
                len(images),

            "total_bytes":
                0,

            "formats":
                {},

            "check":
                (
                    "none"
                    if problem
                    else "decode"
                    if decode
                    else "header"
                ),

            "readable":
                None if problem else 0,

            "unreadable":
                None if problem else 0,

            "unreadable_examples":
                [],

            "dimensions": {

                "minimum_width":
                    None,

                "maximum_width":
                    None,

                "minimum_height":
                    None,

                "maximum_height":
                    None,
            },
        }

        widths = []

        heights = []

        for path in images:

            extension = path.suffix.lower()

            result["formats"][extension] = (
                result["formats"].get(
                    extension,
                    0
                ) + 1
            )

            try:

                result["total_bytes"] += (
                    path.stat().st_size
                )

            except OSError:

                pass

            if problem:

                continue

            try:

                with Image.open(path) as image:

                    width, height = image.size

                    if decode:

                        image.load()

            except Exception:

                result["unreadable"] += 1

                if len(result["unreadable_examples"]) < max_examples:

                    result["unreadable_examples"].append(
                        str(path)
                    )

                continue

            result["readable"] += 1

            widths.append(width)

            heights.append(height)

        if widths:

            result["dimensions"] = {

                "minimum_width":
                    min(widths),

                "maximum_width":
                    max(widths),

                "minimum_height":
                    min(heights),

                "maximum_height":
                    max(heights),
            }

        if problem:

            result["note"] = (
                "Pillow is not installed, so the images "
                "were counted but not opened"
            )

        result["total_gb"] = round(
            result["total_bytes"]
            / (1024 ** 3),
            3
        )

        return result
