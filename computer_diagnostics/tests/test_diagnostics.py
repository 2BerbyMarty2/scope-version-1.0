"""Tests for computer_diagnostics.

Run from the repository root:   .venv/bin/python -m unittest discover -s computer_diagnostics/tests -t . -v

Nearly all of these use fakes (a fake camera, a broken PyTorch, a fake network card, made-up system_profiler and
nvidia-smi output) so they never touch real hardware. RealMachine runs the real report on this computer to check what
it does and does not contain.
"""

from __future__ import annotations

import contextlib
import importlib.abc
import importlib.util
import io
import json
import os
import platform
import re
import socket
import subprocess
import sys
import tempfile
import time
import types
import unittest
from pathlib import Path
from unittest import mock

import cv2
import numpy as np
from PIL import Image

from computer_diagnostics import (
    ComputerDiagnostics,
    DeviceDiagnostics,
    EnvironmentDiagnostics,
    GPUDiagnostics,
    ImageDiagnostics,
    StorageNetworkDiagnostics,
    SystemDiagnostics,
)
from computer_diagnostics import __main__ as cli
from computer_diagnostics.commands import CommandResult, clear_cache, run_cached
from computer_diagnostics.commands import run as run_command
from computer_diagnostics.devices import displays_from_system_profiler, parse_xrandr
from computer_diagnostics.diagnostics import SECTION_NAMES, SECTIONS
from computer_diagnostics.environment import DEVELOPMENT_TOOLS
from computer_diagnostics.gpu import (
    gpus_from_cim,
    gpus_from_lspci,
    gpus_from_nvidia_smi,
    gpus_from_system_profiler,
    memory_gb,
    metal_name,
    vendor_of,
)
from computer_diagnostics.macos import display_entries
from computer_diagnostics.optional_import import try_import
from computer_diagnostics.privacy import hide_credentials, hide_home
from computer_diagnostics.status import SCHEMA_VERSION, Unavailable
from computer_diagnostics.system import parse_cpuinfo_flags

try:
    import psutil
except ImportError:  # pragma: no cover
    psutil = None

REPO_ROOT = Path(__file__).resolve().parents[2]
needs_psutil = unittest.skipIf(psutil is None, "psutil is not installed")


def fast_diagnostics() -> ComputerDiagnostics:
    """A ComputerDiagnostics whose slow sections (they run commands and import PyTorch) are replaced by instant ones."""
    d = ComputerDiagnostics()
    d.system.cpu_info = lambda: {"model": "Test CPU", "physical_cores": 4, "logical_cores": 8}
    d.gpu.gpu_info = lambda: {"gpus": [{"name": "Test GPU"}], "cuda": {"available": False}, "mps": {"available": False}}
    d.environment.python_packages = lambda: {}
    d.environment.development_tools = lambda include_private=False: {}
    d.devices.display_info = lambda: {"displays": []}
    d.image.pytorch_info = lambda: {"installed": False}  # importing PyTorch takes seconds
    return d


def ok_sections(**values) -> dict:
    """A report's results as full_report() would build them, from plain values."""
    return {"sections": {name: {"status": "ok", "value": value} for name, value in values.items()}}


class BrokenTorch(importlib.abc.MetaPathFinder, importlib.abc.Loader):
    """A PyTorch install that raises OSError when imported, as one with a missing library does."""

    def find_spec(self, name, path=None, target=None):
        return importlib.util.spec_from_loader(name, self) if name == "torch" else None

    def create_module(self, spec):
        return None

    def exec_module(self, module):
        raise OSError("libtorch_cpu.dylib: image not found")


@contextlib.contextmanager
def broken_torch():
    finder = BrokenTorch()
    with mock.patch.dict(sys.modules):
        sys.modules.pop("torch", None)
        sys.meta_path.insert(0, finder)
        try:
            yield
        finally:
            sys.meta_path.remove(finder)


def fake_capture(events: dict, existing=(0, 3), failing=(3,)):
    """A stand-in for cv2.VideoCapture that records which devices were opened and released."""

    class FakeCapture:
        def __init__(self, index):
            self.index = index
            events.setdefault("opened", []).append(index)

        def isOpened(self):
            return self.index in existing

        def get(self, prop):
            if self.index in failing:
                raise RuntimeError("backend error")
            return {cv2.CAP_PROP_FRAME_WIDTH: 1280.0, cv2.CAP_PROP_FRAME_HEIGHT: 720.0}.get(prop, 0.0)  # fps: nothing

        def release(self):
            events.setdefault("released", []).append(self.index)

    return FakeCapture


class Sections(unittest.TestCase):
    def test_a_failing_section_is_an_error_and_the_rest_of_the_report_survives(self):
        d = fast_diagnostics()
        d.system.memory_info = mock.Mock(side_effect=RuntimeError("boom"))
        report = d.full_report(include_benchmark=False)
        self.assertEqual(report["sections"]["memory"]["status"], "error")
        self.assertEqual(report["sections"]["memory"]["message"], "RuntimeError: boom")
        self.assertEqual(report["sections_with_errors"], ["memory"])
        self.assertEqual(report["sections"]["system"]["status"], "ok")
        self.assertEqual(report["sections"]["cpu"]["value"]["logical_cores"], 8)
        json.dumps(report)  # still a report that can be saved

    def test_the_summary_copes_with_sections_that_failed(self):
        d = fast_diagnostics()
        d.system.memory_info = mock.Mock(side_effect=RuntimeError("boom"))
        d.full_report(include_benchmark=False)
        text = d.summary()
        self.assertIn("RAM: unknown total / unknown available", text)
        self.assertIn("Sections with errors: memory", text)

    def test_the_summary_says_what_it_knows(self):
        d = ComputerDiagnostics()
        d.results = ok_sections(
            system={"os": "Darwin", "os_release": "25.4.0", "architecture": "arm64", "processor": "arm"},
            cpu={"model": "Apple M3", "physical_cores": 8, "logical_cores": 8},
            memory={"ram": {"total_gb": 16.0, "available_gb": 3.2, "usage_percent": 80.0}},
            gpu={"gpus": [{"name": "Apple M3"}], "cuda": {"available": False}, "mps": {"available": True}},
            opencv={"installed": True, "version": "4.13.0"},
            pytorch={"installed": False},
        )
        lines = d.summary().splitlines()
        for expected in ("OS: Darwin 25.4.0", "Architecture: arm64", "CPU: Apple M3", "Cores: 8 physical / 8 logical",
                         "RAM: 16.0 GB total / 3.2 GB available", "RAM usage: 80.0%", "GPU: Apple M3", "CUDA: Unavailable",
                         "MPS: Available", "OpenCV: 4.13.0", "PyTorch: Not installed"):
            self.assertIn(expected, lines)
        self.assertNotIn("Sections with errors", d.summary())
        self.assertNotIn("Not available here", d.summary())

    def test_the_summary_lists_what_is_not_available(self):
        d = ComputerDiagnostics()
        d.results = {"sections": {"memory": {"status": "missing", "message": "psutil is not installed"},
                                  "battery": {"status": "missing", "message": "psutil is not installed"}}}
        self.assertIn("Not available here: memory, battery", d.summary())

    def test_a_broken_pytorch_does_not_stop_the_report(self):
        with broken_torch(), mock.patch.object(GPUDiagnostics, "system_gpus", return_value=[]):
            d = fast_diagnostics()
            d.gpu.gpu_info = GPUDiagnostics().gpu_info  # the real ones: they are what import torch
            d.image.pytorch_info = ImageDiagnostics().pytorch_info
            d.environment.python_packages = EnvironmentDiagnostics().python_packages
            report = d.full_report(include_benchmark=False)
            problem = {"installed": True, "importable": False, "error": "OSError: libtorch_cpu.dylib: image not found"}
            self.assertEqual(report["sections"]["pytorch"]["value"], problem)  # a broken install is a fact, not a failed section
            self.assertEqual(report["sections"]["gpu"]["value"]["pytorch"], problem)
            self.assertTrue(report["sections"]["python_packages"]["value"]["torch"]["installed"])  # looked up, not imported
            self.assertEqual(report["sections_with_errors"], [])
            self.assertIn("PyTorch: Installed, but it fails to import", d.summary())
            self.assertEqual(report["sections"]["system"]["status"], "ok")

    def test_pytorch_failing_halfway_keeps_what_was_read(self):
        fake_torch = types.SimpleNamespace(
            __version__="9.9", version=types.SimpleNamespace(cuda=None),
            cuda=types.SimpleNamespace(is_available=lambda: False, device_count=mock.Mock(side_effect=RuntimeError("driver"))),
            backends=types.SimpleNamespace(),
        )
        with mock.patch("computer_diagnostics.image_diagnostics.try_import", return_value=(fake_torch, None)):
            info = ImageDiagnostics().pytorch_info()
        self.assertEqual((info["version"], info["cuda_available"], info["error"]), ("9.9", False, "RuntimeError: driver"))


class Contract(unittest.TestCase):
    """What a reader (the Device tab) can rely on: every section says how it went, the same way."""

    def report(self, **options):
        return fast_diagnostics().full_report(include_benchmark=False, **options)

    def test_the_report_has_a_version_and_every_section_has_a_status(self):
        report = self.report()
        self.assertEqual(report["schema_version"], SCHEMA_VERSION)
        self.assertEqual(list(report["sections"]), [name for name in SECTION_NAMES])
        for name, section in report["sections"].items():
            with self.subTest(name):
                self.assertIn(section["status"], ("ok", "missing", "error", "skipped"))
                if section["status"] == "ok":
                    self.assertIn("value", section)
                    self.assertNotIn("message", section)
                else:
                    self.assertIn("message", section)
                    self.assertNotIn("value", section)
        json.dumps(report)

    def test_a_section_that_cannot_be_read_here_is_missing_not_an_error(self):
        d = fast_diagnostics()
        d.system.memory_info = mock.Mock(side_effect=Unavailable("psutil is not installed"))
        report = d.full_report(include_benchmark=False)
        self.assertEqual(report["sections"]["memory"]["status"], "missing")
        self.assertEqual(report["sections"]["memory"]["message"], "psutil is not installed")
        self.assertEqual(report["sections_with_errors"], [])

    def test_without_psutil_the_sections_that_need_it_are_missing(self):
        with mock.patch("computer_diagnostics.system.psutil", None), mock.patch("computer_diagnostics.storage_network.psutil", None), \
                mock.patch("computer_diagnostics.devices.psutil", None):
            d = ComputerDiagnostics()
            for name, function in (("memory", d.system.memory_info), ("storage", d.storage_network.storage_info),
                                   ("network", d.storage_network.network_info), ("battery", d.devices.battery_info),
                                   ("sensors", d.devices.sensors_info)):
                with self.subTest(name):
                    section = ComputerDiagnostics._section(function)
                    self.assertEqual((section["status"], section["message"]), ("missing", "psutil is not installed"))
            cpu = ComputerDiagnostics._section(d.system.cpu_info)  # still tells what it can
            self.assertEqual(cpu["status"], "ok")
            self.assertIsNone(cpu["value"]["physical_cores"])  # not known, and not passed off as the logical count
            self.assertEqual(cpu["value"]["logical_cores"], os.cpu_count())

    def test_things_left_out_on_purpose_are_skipped_and_say_why(self):
        report = fast_diagnostics().full_report(include_benchmark=False)
        for name in ("camera", "image_processing_benchmark"):
            self.assertEqual(report["sections"][name]["status"], "skipped")
            self.assertTrue(report["sections"][name]["message"])
        self.assertNotIn("elapsed_ms", report["sections"]["camera"])

    def test_the_time_each_section_took_is_reported(self):
        report = self.report()
        for name, section in report["sections"].items():
            if section["status"] != "skipped":
                self.assertIsInstance(section["elapsed_ms"], int, name)
                self.assertGreaterEqual(section["elapsed_ms"], 0)
        self.assertGreaterEqual(report["elapsed_ms"], 0)

    def test_the_options_are_echoed_back(self):
        report = self.report(include_private=True, include_raw=True)
        self.assertEqual(report["options"], {"include_benchmark": False, "include_cameras": False, "include_private": True, "include_raw": True,
                                             "include_inference_benchmark": False, "disk_paths": []})
        self.assertEqual(report["platform"], platform.system().lower())

    def test_every_listed_section_has_something_to_run_and_the_reverse(self):
        # The list that plan() reads and the functions that full_report() runs must not drift apart.
        functions = ComputerDiagnostics()._functions(False, False)
        self.assertEqual(set(functions), set(SECTION_NAMES))
        self.assertEqual(len(SECTION_NAMES), len(set(SECTION_NAMES)))
        for section in SECTIONS:
            self.assertTrue(section["title"] and section["description"], section["name"])


class Selection(unittest.TestCase):
    def test_only_the_sections_asked_for_are_read_in_report_order(self):
        d = fast_diagnostics()
        report = d.full_report(include_benchmark=False, sections=["memory", "cpu"])
        self.assertEqual(list(report["sections"]), ["cpu", "memory"])

    def test_the_slow_ones_can_be_left_for_later(self):
        slow = [section["name"] for section in SECTIONS if section["slow"]]
        self.assertEqual(set(slow), {"gpu", "development_tools", "pytorch", "inference_benchmark"})
        quick = [name for name in SECTION_NAMES if name not in slow]
        report = fast_diagnostics().full_report(include_benchmark=False, sections=quick)
        self.assertFalse(set(slow) & set(report["sections"]))

    def test_an_unknown_name_is_an_error_that_lists_the_choices(self):
        with self.assertRaisesRegex(ValueError, "Unknown section\\(s\\): nope.*Choose from: system"):
            fast_diagnostics().full_report(sections=["cpu", "nope"])
        with self.assertRaises(ValueError):
            fast_diagnostics().plan(sections=["nope"])

    def test_no_sections_is_an_empty_report(self):
        self.assertEqual(fast_diagnostics().full_report(sections=[])["sections"], {})


class Plan(unittest.TestCase):
    """plan() says what a report would run, without running it: the text of the consent step."""

    def test_it_runs_nothing(self):
        with mock.patch("subprocess.run", side_effect=AssertionError("a program was run")), \
                mock.patch("cv2.VideoCapture", side_effect=AssertionError("a camera was opened")):
            plan = ComputerDiagnostics().plan(include_cameras=True)
        self.assertTrue(plan["sections"])
        json.dumps(plan)

    def test_it_lists_the_same_sections_as_the_report_in_the_same_order(self):
        d = fast_diagnostics()
        plan = d.plan(include_benchmark=False)
        report = d.full_report(include_benchmark=False)
        self.assertEqual([s["name"] for s in plan["sections"]], list(report["sections"]))
        self.assertEqual({s["name"] for s in plan["sections"] if not s["included"]},
                         {name for name, s in report["sections"].items() if s["status"] == "skipped"})

    def test_cameras_and_the_speed_test_say_when_they_would_not_run(self):
        by_name = {s["name"]: s for s in ComputerDiagnostics().plan(include_benchmark=False)["sections"]}
        self.assertFalse(by_name["camera"]["included"])
        self.assertIn("switches them on", by_name["camera"]["reason"])
        self.assertEqual(len(by_name["camera"]["runs"]), 1)  # what it would do if it were switched on
        self.assertFalse(by_name["image_processing_benchmark"]["included"])
        on = {s["name"]: s for s in ComputerDiagnostics().plan(include_cameras=True)["sections"]}
        self.assertTrue(on["camera"]["included"])
        self.assertIn("switches them on", on["camera"]["runs"][0])
        self.assertTrue(on["image_processing_benchmark"]["included"])

    def test_what_runs_depends_on_the_operating_system(self):
        def runs(system, name):
            with mock.patch("platform.system", return_value=system):
                return {s["name"]: s for s in ComputerDiagnostics().plan()["sections"]}[name]["runs"]

        self.assertIn("system_profiler SPDisplaysDataType -json", runs("Darwin", "display"))
        self.assertEqual(runs("Linux", "display"), ["xrandr --query"])
        self.assertEqual(runs("Windows", "display"), [])
        self.assertIn("lspci -mm", runs("Linux", "gpu"))
        self.assertNotIn("lspci -mm", runs("Darwin", "gpu"))
        self.assertTrue(any("nvidia-smi" in r for r in runs("Windows", "gpu")))  # NVIDIA is looked for everywhere
        self.assertEqual(runs("Darwin", "cpu"), ["sysctl -n machdep.cpu.brand_string"])
        self.assertEqual(runs("Linux", "cpu"), ["read /proc/cpuinfo"])
        self.assertEqual(runs("Darwin", "memory"), [])

    def test_the_tools_it_would_run_are_the_ones_the_report_runs(self):
        with mock.patch("platform.system", return_value="Darwin"):
            runs = {s["name"]: s for s in ComputerDiagnostics().plan()["sections"]}["development_tools"]["runs"]
        self.assertEqual(len(runs), len(DEVELOPMENT_TOOLS))
        self.assertIn("go version", runs)  # not "go --version"
        self.assertIn("java -version", runs)
        self.assertIn("git --version", runs)

    def test_it_says_what_private_and_raw_would_add_only_when_asked(self):
        plain = ComputerDiagnostics().plan()
        self.assertEqual((plain["private_adds"], plain["raw_adds"]), ([], []))
        asked = ComputerDiagnostics().plan(include_private=True, include_raw=True)
        self.assertIn("host name", asked["private_adds"])
        self.assertIn("IP addresses", asked["private_adds"])
        self.assertIn("OpenCV build information", asked["raw_adds"])

    def test_it_can_be_limited_to_some_sections(self):
        plan = ComputerDiagnostics().plan(sections=["gpu", "cpu"])
        self.assertEqual([s["name"] for s in plan["sections"]], ["cpu", "gpu"])
        self.assertEqual(plan["schema_version"], SCHEMA_VERSION)


class Cameras(unittest.TestCase):
    def test_the_report_does_not_open_a_camera_unless_asked(self):
        with mock.patch("cv2.VideoCapture", side_effect=AssertionError("a camera was opened")) as capture:
            report = fast_diagnostics().full_report(include_benchmark=False)
        capture.assert_not_called()
        self.assertEqual(report["sections"]["camera"]["status"], "skipped")
        self.assertNotIn("camera", report["sections_with_errors"])

    def test_cameras_are_looked_for_when_asked(self):
        events: dict = {}
        with mock.patch("cv2.VideoCapture", fake_capture(events, existing=(0,), failing=())):
            report = fast_diagnostics().full_report(include_benchmark=False, include_cameras=True)
        self.assertEqual(report["sections"]["camera"]["value"]["count"], 1)
        self.assertEqual(events["opened"], list(range(10)))

    def test_every_device_is_released_even_when_reading_one_fails(self):
        events: dict = {}
        with mock.patch("cv2.VideoCapture", fake_capture(events, existing=(0, 3), failing=(3,))):
            info = DeviceDiagnostics().camera_info()
        self.assertEqual(events["opened"], list(range(10)))
        self.assertEqual(events["released"], list(range(10)))  # 3 raised, and was still let go
        self.assertEqual([c["index"] for c in info["cameras"]], [0])  # the failure didn't lose camera 0
        self.assertEqual(info["errors"], [{"index": 3, "error": "RuntimeError: backend error"}])

    def test_a_property_the_camera_did_not_report_is_none_not_zero(self):
        with mock.patch("cv2.VideoCapture", fake_capture({}, existing=(0,), failing=())):
            camera = DeviceDiagnostics().camera_info(max_devices=1)["cameras"][0]
        self.assertEqual((camera["width"], camera["height"], camera["fps"]), (1280, 720, None))

    def test_no_opencv_means_the_section_is_missing(self):
        with mock.patch("computer_diagnostics.devices.try_import", return_value=(None, {"installed": False})):
            with self.assertRaisesRegex(Unavailable, "OpenCV is not installed"):
                DeviceDiagnostics().camera_info()
        broken = {"installed": True, "importable": False, "error": "OSError: no libav"}
        with mock.patch("computer_diagnostics.devices.try_import", return_value=(None, broken)):
            with self.assertRaisesRegex(Unavailable, "no libav"):
                DeviceDiagnostics().camera_info()


class Processor(unittest.TestCase):
    def cpu_model(self, system, processor="", sysctl=None, cpuinfo=None):
        with mock.patch("platform.system", return_value=system), mock.patch("platform.processor", return_value=processor), \
                mock.patch("computer_diagnostics.system.run", return_value=sysctl or CommandResult(ok=False, error="not found")):
            if cpuinfo is None:
                return SystemDiagnostics().cpu_model()
            with mock.patch("builtins.open", mock.mock_open(read_data=cpuinfo)):
                return SystemDiagnostics().cpu_model()

    def test_the_model_comes_from_the_system_not_from_platform_processor(self):
        self.assertEqual(self.cpu_model("Darwin", "arm", CommandResult(ok=True, stdout="Apple M3\n")), "Apple M3")
        self.assertEqual(self.cpu_model("Linux", "x86_64", cpuinfo="processor : 0\nmodel name\t: AMD Ryzen 7 5800X 8-Core Processor\n"), "AMD Ryzen 7 5800X 8-Core Processor")
        self.assertEqual(self.cpu_model("Windows", "Intel64 Family 6 Model 158 Stepping 10, GenuineIntel"), "Intel64 Family 6 Model 158 Stepping 10, GenuineIntel")

    def test_a_generic_answer_is_not_a_model(self):
        for generic in ("arm", "arm64", "x86_64", "AMD64", "aarch64", "i386", ""):
            self.assertIsNone(self.cpu_model("Windows", generic), generic)
        self.assertIsNone(self.cpu_model("Darwin", "arm"))  # sysctl failed, and "arm" is all platform knows

    def test_usage_is_one_sample_so_the_overall_figure_is_the_mean_of_the_cores(self):
        fake = types.SimpleNamespace(
            cpu_count=lambda logical=True: 8 if logical else 4,
            cpu_percent=mock.Mock(return_value=[10.0, 30.0]),
            cpu_freq=mock.Mock(return_value=types.SimpleNamespace(current=3000, min=800, max=4000)),
        )
        with mock.patch("computer_diagnostics.system.psutil", fake), mock.patch("computer_diagnostics.system.run", return_value=CommandResult(ok=False)):
            info = SystemDiagnostics().cpu_info(sample_seconds=0.01)
        fake.cpu_percent.assert_called_once_with(interval=0.01, percpu=True)
        self.assertEqual((info["usage_percent"], info["per_core_usage"]), (20.0, [10.0, 30.0]))
        self.assertEqual(info["frequency"], {"current_mhz": 3000, "min_mhz": 800, "max_mhz": 4000})

    def test_one_part_failing_does_not_lose_the_others(self):
        fake = types.SimpleNamespace(
            cpu_count=lambda logical=True: 8 if logical else 4,
            cpu_percent=lambda interval=None, percpu=False: [5.0],
            cpu_freq=mock.Mock(side_effect=NotImplementedError("cpu_freq not supported")),
        )
        with mock.patch("computer_diagnostics.system.psutil", fake), mock.patch("os.getloadavg", return_value=(1.0, 2.0, 3.0)):
            info = SystemDiagnostics().cpu_info(sample_seconds=0.01)
        self.assertEqual(info["errors"], {"frequency": "cpu_freq not supported"})
        self.assertIsNone(info["frequency"])
        self.assertEqual(info["load_average"], [1.0, 2.0, 3.0])  # used to be skipped after the failure
        self.assertEqual((info["physical_cores"], info["usage_percent"]), (4, 5.0))

    def features(self, machine, system="Darwin", cpuinfo=None):
        with mock.patch("platform.machine", return_value=machine), mock.patch("platform.system", return_value=system), \
                mock.patch.dict(sys.modules, {"cpuinfo": None}):  # py-cpuinfo not installed
            if cpuinfo is None:
                return SystemDiagnostics().cpu_features()
            with mock.patch("builtins.open", mock.mock_open(read_data=cpuinfo)):
                return SystemDiagnostics().cpu_features()

    def test_64_bit_arm_always_has_neon_and_no_x86_sets(self):
        for machine in ("arm64", "aarch64"):
            result = self.features(machine)
            self.assertEqual(result["simd"]["NEON"], True)
            self.assertFalse(any(result["simd"][name] for name in ("SSE", "SSE2", "SSE3", "AVX", "AVX2", "AVX512")))
            self.assertEqual(result["flags_source"], "architecture")

    def test_what_is_not_known_is_none_not_false(self):
        result = self.features("x86_64", system="Darwin")  # no py-cpuinfo, and no /proc/cpuinfo on a Mac
        self.assertEqual(set(result["simd"].values()), {None})
        self.assertIsNone(result["flags_source"])

    def test_linux_flags_are_read_as_whole_words(self):
        text = "processor : 0\nflags\t\t: fpu sse sse2 ssse3 avx512f avx512bw\n"
        result = self.features("x86_64", "Linux", text)
        simd = result["simd"]
        self.assertEqual((simd["SSE"], simd["SSE2"], simd["SSE3"], simd["AVX512"]), (True, True, True, True))
        self.assertEqual((simd["AVX"], simd["AVX2"]), (False, False))  # "avx512f" does not contain the word "avx"
        self.assertEqual(result["flags_source"], "/proc/cpuinfo")
        self.assertEqual(self.features("x86_64", "Linux", "flags : fpu pni")["simd"]["SSE3"], True)  # pni is SSE3's other name

    def test_32_bit_arm_has_neon_only_if_it_says_so(self):
        self.assertTrue(self.features("armv7l", "Linux", "Features : half thumb neon vfpv3\n")["simd"]["NEON"])
        self.assertFalse(self.features("armv7l", "Linux", "Features : half thumb vfpv3\n")["simd"]["NEON"])

    def test_parse_cpuinfo_flags(self):
        self.assertEqual(parse_cpuinfo_flags("model name : x\nflags : a B c\nFeatures: d\n"), {"a", "b", "c", "d"})
        self.assertEqual(parse_cpuinfo_flags("no flags here"), set())


class Graphics(unittest.TestCase):
    APPLE = {
        "_name": "Apple M3", "sppci_model": "Apple M3", "sppci_cores": "10", "spdisplays_vendor": "sppci_vendor_Apple",
        "spdisplays_mtlgpufamilysupport": "spdisplays_metal4", "sppci_bus": "spdisplays_builtin",
        "spdisplays_ndrvs": [{"_name": "Color LCD", "_spdisplays_display-serial-number": "SERIAL-1234", "_spdisplays_display-product-id": "PRODUCT-9"}],
    }

    def test_vendor_and_small_helpers(self):
        for name, vendor in (("NVIDIA GeForce RTX 3060", "nvidia"), ("Quadro P620", "nvidia"), ("AMD Radeon Pro 5500M", "amd"),
                             ("Advanced Micro Devices, Inc. [AMD/ATI]", "amd"), ("Intel(R) UHD Graphics 620", "intel"),
                             ("Apple M3 Pro", "apple"), ("Microsoft Basic Render Driver", None), (None, None)):
            self.assertEqual(vendor_of(name), vendor, name)
        self.assertEqual((metal_name("spdisplays_metal4"), metal_name("spdisplays_metal3"), metal_name("spdisplays_supported"), metal_name(None)),
                         ("Metal 4", "Metal 3", "Metal", None))
        self.assertEqual((memory_gb("8 GB"), memory_gb("1536 MB"), memory_gb("nope"), memory_gb(None)), (8.0, 1.5, None, None))

    def test_a_mac_graphics_card_is_read_and_no_serial_number_comes_with_it(self):
        gpus = gpus_from_system_profiler([self.APPLE])
        self.assertEqual(gpus, [{"name": "Apple M3", "vendor": "apple", "source": "system_profiler", "cores": 10,
                                 "shared_memory": True, "metal": "Metal 4"}])
        self.assertNotIn("SERIAL", json.dumps(gpus))
        self.assertNotIn("PRODUCT", json.dumps(gpus))

    def test_intel_and_amd_cards_on_a_mac(self):
        amd = {"sppci_model": "AMD Radeon Pro 5500M", "spdisplays_vendor": "sppci_vendor_amd", "spdisplays_vram": "8 GB", "spdisplays_mtlgpufamilysupport": "spdisplays_metal3"}
        intel = {"sppci_model": "Intel UHD Graphics 630", "spdisplays_vendor": "sppci_vendor_Intel", "spdisplays_vram_shared": "1536 MB"}
        found = {g["name"]: g for g in gpus_from_system_profiler([intel, amd, {"nothing": 1}])}
        self.assertEqual((found["AMD Radeon Pro 5500M"]["vendor"], found["AMD Radeon Pro 5500M"]["memory_gb"], found["AMD Radeon Pro 5500M"]["shared_memory"]), ("amd", 8.0, False))
        self.assertEqual((found["Intel UHD Graphics 630"]["memory_gb"], "metal" in found["Intel UHD Graphics 630"]), (1.5, False))
        self.assertEqual(len(found), 2)  # the entry with no name is skipped

    def test_nvidia_smi_output(self):
        query = "NVIDIA GeForce RTX 3060, 12288, 552.22\nNVIDIA GeForce RTX 3060, 12288, 552.22\nnot a line\n"
        gpus = gpus_from_nvidia_smi(query, "| NVIDIA-SMI 552.22   Driver Version: 552.22   CUDA Version: 12.4 |")
        self.assertEqual(len(gpus), 2)
        self.assertEqual(gpus[0], {"name": "NVIDIA GeForce RTX 3060", "vendor": "nvidia", "driver": "552.22", "source": "nvidia-smi",
                                   "memory_gb": 12.0, "cuda_driver_version": "12.4"})
        self.assertNotIn("cuda_driver_version", gpus_from_nvidia_smi(query, "")[0])

    def test_lspci_output(self):
        text = ('00:02.0 "VGA compatible controller" "Intel Corporation" "UHD Graphics 620" -r07 "Dell" "Device 0871"\n'
                '01:00.0 "3D controller" "NVIDIA Corporation" "GP108M [GeForce MX150]" -ra1 "Dell" "Device 0871"\n'
                '00:1f.3 "Audio device" "Intel Corporation" "Sunrise Point-LP HD Audio" -r21 "Dell" "Device 0871"\n')
        gpus = gpus_from_lspci(text)
        self.assertEqual([(g["name"], g["vendor"]) for g in gpus],
                         [("Intel Corporation UHD Graphics 620", "intel"), ("NVIDIA Corporation GP108M [GeForce MX150]", "nvidia")])

    def test_windows_output_one_card_or_several_or_rubbish(self):
        one = '{"Name":"NVIDIA GeForce GTX 1650","DriverVersion":"31.0.15.5222"}'
        many = '[{"Name":"Intel(R) UHD Graphics","DriverVersion":"1.0"},{"Name":"NVIDIA GeForce GTX 1650","DriverVersion":"2.0"},{"Name":null}]'
        self.assertEqual(gpus_from_cim(one), [{"name": "NVIDIA GeForce GTX 1650", "vendor": "nvidia", "source": "windows", "driver": "31.0.15.5222"}])
        self.assertEqual([g["vendor"] for g in gpus_from_cim(many)], ["intel", "nvidia"])
        self.assertEqual((gpus_from_cim("not json"), gpus_from_cim("[]")), ([], []))

    def command(self, answers):
        """A fake run() that answers by the program's name."""
        def fake(command, timeout=10):
            return answers.get(command[0], CommandResult(ok=False, error="not found"))
        return fake

    def test_a_mac_lists_its_card_and_no_nvidia_is_normal(self):
        with mock.patch("platform.system", return_value="Darwin"), mock.patch("computer_diagnostics.gpu.display_entries", return_value=[self.APPLE]), \
                mock.patch("computer_diagnostics.gpu.run", self.command({})):
            warnings: list = []
            gpus = GPUDiagnostics().system_gpus(warnings)
        self.assertEqual([g["name"] for g in gpus], ["Apple M3"])
        self.assertEqual(warnings, [])  # a tool that is not there is not a problem

    def test_nvidia_smi_replaces_the_less_detailed_entry_for_the_same_card(self):
        lspci = CommandResult(ok=True, stdout='00:02.0 "VGA compatible controller" "Intel Corporation" "UHD Graphics 620"\n'
                                                '01:00.0 "3D controller" "NVIDIA Corporation" "GP108M [GeForce MX150]"\n')
        smi = CommandResult(ok=True, stdout="NVIDIA GeForce MX150, 2048, 470.1\n")
        with mock.patch("platform.system", return_value="Linux"), mock.patch("computer_diagnostics.gpu.run", self.command({"lspci": lspci, "nvidia-smi": smi})):
            gpus = GPUDiagnostics().system_gpus([])
        self.assertEqual([(g["vendor"], g["source"]) for g in gpus], [("intel", "lspci"), ("nvidia", "nvidia-smi")])  # the card once, from the better source

    def test_a_tool_that_fails_is_a_warning_and_does_not_stop_the_section(self):
        with mock.patch("platform.system", return_value="Darwin"), \
                mock.patch("computer_diagnostics.gpu.display_entries", side_effect=Unavailable("system_profiler timed out after 10 s")), \
                mock.patch("computer_diagnostics.gpu.run", self.command({"nvidia-smi": CommandResult(ok=False, error="exit code 9")})):
            warnings: list = []
            self.assertEqual(GPUDiagnostics().system_gpus(warnings), [])
        self.assertEqual(warnings, ["system_profiler timed out after 10 s", "nvidia-smi exit code 9"])

    def gpu_info(self, system, gpus, torch=None):
        problem = None if torch else {"installed": False}
        with mock.patch("platform.system", return_value=system), mock.patch.object(GPUDiagnostics, "system_gpus", return_value=gpus), \
                mock.patch("computer_diagnostics.gpu.try_import", return_value=(torch, problem)):
            return GPUDiagnostics().gpu_info()

    def test_metal_is_known_from_the_cards_not_assumed_for_every_mac(self):
        self.assertEqual(self.gpu_info("Darwin", [{"name": "Apple M3", "metal": "Metal 4"}])["metal"], {"available": True, "version": "Metal 4"})
        self.assertFalse(self.gpu_info("Darwin", [{"name": "Old card"}])["metal"]["available"])
        self.assertIsNone(self.gpu_info("Darwin", [])["metal"]["available"])  # nothing read: not known
        self.assertFalse(self.gpu_info("Linux", [{"name": "x"}])["metal"]["available"])

    def test_pytorchs_cuda_devices_are_kept_apart_from_the_system_list(self):
        properties = types.SimpleNamespace(name="NVIDIA A100", total_memory=40 * 1024 ** 3, major=8, minor=0)
        torch = types.SimpleNamespace(
            __version__="2.5", version=types.SimpleNamespace(cuda="12.1"), backends=types.SimpleNamespace(),
            cuda=types.SimpleNamespace(is_available=lambda: True, device_count=lambda: 1, get_device_properties=lambda i: properties),
        )
        info = self.gpu_info("Linux", [{"name": "listed by the system"}], torch)
        self.assertEqual(info["gpus"], [{"name": "listed by the system"}])
        self.assertEqual(info["cuda"], {"available": True, "version": "12.1",
                                        "devices": [{"index": 0, "name": "NVIDIA A100", "memory_gb": 40.0, "compute_capability": "8.0"}]})

    def test_warnings_are_only_there_when_there_are_some(self):
        self.assertNotIn("warnings", self.gpu_info("Linux", []))


class Displays(unittest.TestCase):
    MAC = [{"spdisplays_ndrvs": [{
        "_name": "Color LCD", "_spdisplays_display-serial-number": "SERIAL-1234", "_spdisplays_display-product-id": "PRODUCT-9",
        "_spdisplays_resolution": "1470 x 956 @ 60.00Hz", "_spdisplays_pixels": "2940 x 1912", "spdisplays_main": "spdisplays_yes",
        "spdisplays_connection_type": "spdisplays_internal", "spdisplays_pixelresolution": "spdisplays_2560x1664Retina",
    }, {
        "_name": "DELL U2720Q", "_spdisplays_resolution": "1920 x 1080", "spdisplays_main": "spdisplays_no",
    }]}]

    def test_mac_displays_are_read_and_no_serial_number_comes_with_them(self):
        displays = displays_from_system_profiler(self.MAC)
        self.assertEqual(displays[0], {"name": "Color LCD", "resolution": "1470 x 956", "native_resolution": "2940 x 1912", "refresh_hz": 60.0,
                                       "main": True, "built_in": True, "retina": True})
        self.assertEqual(displays[1], {"name": "DELL U2720Q", "resolution": "1920 x 1080", "native_resolution": None, "refresh_hz": None,
                                       "main": False, "built_in": False, "retina": False})
        for secret in ("SERIAL", "PRODUCT"):
            self.assertNotIn(secret, json.dumps(displays))

    def test_xrandr_output(self):
        text = ("Screen 0: minimum 320 x 200, current 3840 x 1080, maximum 16384 x 16384\n"
                "eDP-1 connected primary 1920x1080+0+0 (normal left inverted right x axis y axis) 344mm x 194mm\n"
                "   1920x1080     60.01*+  59.97    59.96\n"
                "   1680x1050     59.95    59.88\n"
                "HDMI-1 connected 1920x1080+1920+0 (normal left inverted right x axis y axis) 527mm x 296mm\n"
                "   1920x1080     50.00 +  60.00*   59.94\n"
                "DP-1 connected (normal left inverted right x axis y axis)\n"
                "   1024x768      60.00\n"
                "VGA-1 disconnected (normal left inverted right x axis y axis)\n")
        self.assertEqual(parse_xrandr(text), [
            {"name": "eDP-1", "resolution": "1920 x 1080", "refresh_hz": 60.01, "main": True},
            {"name": "HDMI-1", "resolution": "1920 x 1080", "refresh_hz": 60.0, "main": False},
            {"name": "DP-1", "resolution": None, "refresh_hz": None, "main": False},  # connected, but switched off
        ])

    def test_a_failure_is_a_reason_not_a_result(self):
        with mock.patch("platform.system", return_value="Linux"), \
                mock.patch("computer_diagnostics.devices.run", return_value=CommandResult(ok=False, stderr="Can't open display \n", error="exit code 1")):
            with self.assertRaises(Unavailable) as caught:
                DeviceDiagnostics().display_info()
        self.assertEqual(str(caught.exception), "xrandr exit code 1: Can't open display")
        with mock.patch("platform.system", return_value="Darwin"), \
                mock.patch("computer_diagnostics.devices.display_entries", side_effect=Unavailable("system_profiler not found")):
            with self.assertRaisesRegex(Unavailable, "system_profiler not found"):
                DeviceDiagnostics().display_info()

    def test_other_systems_say_so(self):
        with mock.patch("platform.system", return_value="Windows"):
            with self.assertRaisesRegex(Unavailable, "only read on macOS and Linux"):
                DeviceDiagnostics().display_info()

    def test_system_profiler_output_that_is_not_json_is_unavailable(self):
        clear_cache()
        for output in ("not json", '{"other": 1}', '{"SPDisplaysDataType": 5}'):
            with self.subTest(output=output), mock.patch("computer_diagnostics.macos.run_cached", return_value=CommandResult(ok=True, stdout=output)):
                with self.assertRaisesRegex(Unavailable, "could not be read"):
                    display_entries()
        with mock.patch("computer_diagnostics.macos.run_cached", return_value=CommandResult(ok=False, error="timed out after 10 s")):
            with self.assertRaisesRegex(Unavailable, "system_profiler timed out after 10 s"):
                display_entries()


class Storage(unittest.TestCase):
    def fake_psutil(self, partitions, usage):
        return types.SimpleNamespace(
            disk_partitions=lambda all=False: [types.SimpleNamespace(device=d, mountpoint=m, fstype=f) for d, m, f in partitions],
            disk_usage=lambda mountpoint: usage[mountpoint],
            disk_io_counters=lambda perdisk=True: {},
        )

    def usage(self, total_gb, used_gb):
        gb = 1024 ** 3
        return types.SimpleNamespace(total=total_gb * gb, used=used_gb * gb, free=(total_gb - used_gb) * gb, percent=round(used_gb / total_gb * 100, 1))

    def test_a_mac_disk_is_one_entry_however_many_volumes_it_has(self):
        internal, backup = self.usage(460, 300), self.usage(2000, 500)
        partitions = [("/dev/disk3s1s1", "/", "apfs"), ("/dev/disk3s5", "/System/Volumes/Data", "apfs"), ("/dev/disk3s6", "/System/Volumes/VM", "apfs"),
                      ("/dev/disk1s1", "/System/Volumes/iSCPreboot", "apfs"), ("/dev/disk5s1", "/Library/Developer/CoreSimulator/Volumes/iOS", "apfs"),
                      ("/dev/disk4s2", "/Volumes/Backup", "apfs")]
        usage = {"/": internal, "/System/Volumes/Data": internal, "/System/Volumes/VM": internal, "/System/Volumes/iSCPreboot": self.usage(1, 0),
                 "/Library/Developer/CoreSimulator/Volumes/iOS": self.usage(16, 5), "/Volumes/Backup": backup}
        with mock.patch("platform.system", return_value="Darwin"), mock.patch("computer_diagnostics.storage_network.psutil", self.fake_psutil(partitions, usage)):
            disks = StorageNetworkDiagnostics().storage_info()["partitions"]
            everything = StorageNetworkDiagnostics().storage_info(include_internal=True)["partitions"]
        self.assertEqual([d["mountpoint"] for d in disks], ["/", "/Volumes/Backup"])
        self.assertEqual(disks[0]["mountpoints"], ["/", "/System/Volumes/Data", "/System/Volumes/VM"])
        self.assertEqual((disks[0]["total_gb"], disks[0]["free_gb"]), (460.0, 160.0))
        self.assertEqual(len(everything), 4)  # the two system volumes come back when asked for

    def test_on_linux_a_bind_mount_is_the_same_disk_but_tmpfs_mounts_are_not(self):
        partitions = [("/dev/sda1", "/", "ext4"), ("/dev/sda1", "/var/lib/docker/bind", "ext4"), ("tmpfs", "/run", "tmpfs"), ("tmpfs", "/dev/shm", "tmpfs")]
        usage = {"/": self.usage(500, 100), "/var/lib/docker/bind": self.usage(500, 100), "/run": self.usage(2, 1), "/dev/shm": self.usage(8, 0)}
        with mock.patch("platform.system", return_value="Linux"), mock.patch("computer_diagnostics.storage_network.psutil", self.fake_psutil(partitions, usage)):
            disks = StorageNetworkDiagnostics().storage_info()["partitions"]
        self.assertEqual([(d["mountpoint"], d["total_gb"]) for d in disks], [("/", 500.0), ("/run", 2.0), ("/dev/shm", 8.0)])
        self.assertEqual(disks[0]["mountpoints"], ["/", "/var/lib/docker/bind"])

    def test_the_shortest_path_names_a_disk_that_has_no_root(self):
        partitions = [("/dev/sdb1", "/mnt/data/deep", "ext4"), ("/dev/sdb1", "/mnt/data", "ext4")]
        usage = {"/mnt/data/deep": self.usage(100, 1), "/mnt/data": self.usage(100, 1)}
        with mock.patch("platform.system", return_value="Linux"), mock.patch("computer_diagnostics.storage_network.psutil", self.fake_psutil(partitions, usage)):
            disks = StorageNetworkDiagnostics().storage_info()["partitions"]
        self.assertEqual(disks[0]["mountpoint"], "/mnt/data")

    def test_a_mount_that_cannot_be_measured_is_left_out(self):
        partitions = [("/dev/sda1", "/", "ext4"), ("/dev/sdc1", "/mnt/locked", "ext4")]
        fake = self.fake_psutil(partitions, {})

        def measure(mountpoint):
            if mountpoint == "/mnt/locked":
                raise PermissionError()
            return self.usage(10, 1)

        fake.disk_usage = measure
        with mock.patch("platform.system", return_value="Linux"), mock.patch("computer_diagnostics.storage_network.psutil", fake):
            disks = StorageNetworkDiagnostics().storage_info()["partitions"]
        self.assertEqual([d["mountpoint"] for d in disks], ["/"])


class Sensors(unittest.TestCase):
    def test_a_missing_feature_is_told_from_no_sensors(self):
        with mock.patch("computer_diagnostics.devices.psutil", types.SimpleNamespace()):  # no sensors_* at all, as on macOS
            info = DeviceDiagnostics().sensors_info()
        self.assertEqual((info["supported"], info["temperatures"], info["fans"]), ({"temperatures": False, "fans": False}, {}, {}))
        fake = types.SimpleNamespace(sensors_temperatures=lambda: {}, sensors_fans=lambda: {})  # supported, and nothing reports
        with mock.patch("computer_diagnostics.devices.psutil", fake):
            self.assertEqual(DeviceDiagnostics().sensors_info()["supported"], {"temperatures": True, "fans": True})

    def test_readings_and_failures(self):
        reading = types.SimpleNamespace(label="CPU", current=55.0, high=90.0, critical=100.0)
        fan = types.SimpleNamespace(label="fan1", current=1200)
        fake = types.SimpleNamespace(sensors_temperatures=lambda: {"coretemp": [reading]}, sensors_fans=mock.Mock(side_effect=OSError("no fans")))
        with mock.patch("computer_diagnostics.devices.psutil", fake):
            info = DeviceDiagnostics().sensors_info()
        self.assertEqual(info["temperatures"], {"coretemp": [{"label": "CPU", "current_c": 55.0, "high_c": 90.0, "critical_c": 100.0}]})
        self.assertEqual(info["errors"], {"fans": "no fans"})  # said, not swallowed
        self.assertNotIn("battery", info)  # the battery has its own section

    def test_battery(self):
        cases = ((None, {"present": False}),
                 (types.SimpleNamespace(percent=80, power_plugged=False, secsleft=3600), {"present": True, "percentage": 80, "charging": False, "seconds_remaining": 3600}),
                 (types.SimpleNamespace(percent=100, power_plugged=True, secsleft=-2), {"present": True, "percentage": 100, "charging": True, "seconds_remaining": None}))
        for battery, expected in cases:
            with mock.patch("computer_diagnostics.devices.psutil", types.SimpleNamespace(sensors_battery=lambda battery=battery: battery)):
                self.assertEqual(DeviceDiagnostics().battery_info(), expected)


class Tools(unittest.TestCase):
    def version(self, tool, answer):
        with mock.patch("computer_diagnostics.environment.run", return_value=answer) as run_mock:
            return EnvironmentDiagnostics.command_version(tool), run_mock.call_args[0][0]

    def test_each_tool_is_asked_the_way_it_answers(self):
        self.assertEqual(self.version("git", CommandResult(ok=True, stdout="git version 2.50.1\n")), ("git version 2.50.1", ["git", "--version"]))
        self.assertEqual(self.version("go", CommandResult(ok=True, stdout="go version go1.22.1 linux/amd64\n"))[1], ["go", "version"])
        java = self.version("java", CommandResult(ok=True, stderr='openjdk version "17.0.9" 2023-10-17\nOpenJDK Runtime Environment\n'))
        self.assertEqual(java, ('openjdk version "17.0.9" 2023-10-17', ["java", "-version"]))  # java prints to stderr

    def test_only_the_first_line_is_kept(self):
        self.assertEqual(self.version("gcc", CommandResult(ok=True, stdout="gcc (Ubuntu 11.4.0) 11.4.0\nCopyright (C) 2021\nThis is free software\n"))[0], "gcc (Ubuntu 11.4.0) 11.4.0")

    def test_error_text_is_never_taken_for_a_version(self):
        for answer in (CommandResult(ok=False, stderr="flag provided but not defined: -version", error="exit code 2"),
                       CommandResult(ok=False, error="timed out after 5 s"), CommandResult(ok=True)):
            self.assertIsNone(self.version("go", answer)[0])

    def test_an_installed_tool_is_asked_and_a_missing_one_is_not(self):
        with mock.patch("shutil.which", side_effect=lambda tool: f"/usr/bin/{tool}" if tool == "git" else None), \
                mock.patch("computer_diagnostics.environment.run", return_value=CommandResult(ok=True, stdout="git version 2\n")) as run_mock:
            tools = EnvironmentDiagnostics().development_tools()
        self.assertEqual(set(tools), set(DEVELOPMENT_TOOLS))
        self.assertEqual(tools["git"], {"installed": True, "path": "/usr/bin/git", "version": "git version 2"})
        self.assertEqual(tools["docker"], {"installed": False, "path": None, "version": None})
        run_mock.assert_called_once()

    def test_the_path_of_a_tool_hides_the_home_directory(self):
        home = os.path.expanduser("~")
        with mock.patch("shutil.which", return_value=f"{home}/.nvm/bin/node"), mock.patch("computer_diagnostics.environment.run", return_value=CommandResult(ok=True, stdout="v1\n")):
            self.assertEqual(EnvironmentDiagnostics().development_tools()["node"]["path"], "~/.nvm/bin/node")


class Benchmark(unittest.TestCase):
    def test_it_needs_at_least_one_run(self):
        for bad in (0, -1):
            with self.assertRaisesRegex(ValueError, "at least 1"):
                ImageDiagnostics().benchmark(iterations=bad)

    def test_each_step_is_warmed_up_once_and_timed_the_asked_number_of_times(self):
        with mock.patch("cv2.resize", wraps=cv2.resize) as resize:
            result = ImageDiagnostics().benchmark(width=64, height=48, iterations=3)
        self.assertEqual(resize.call_count, 4)  # one warm-up run, then three timed
        self.assertEqual((result["resolution"], result["iterations"]), ([64, 48], 3))
        self.assertEqual(set(result["results"]), {"grayscale", "resize", "gaussian_blur", "canny", "numpy_mean"})

    def test_the_figures_are_consistent(self):
        for name, step in ImageDiagnostics().benchmark(width=64, height=48, iterations=5)["results"].items():
            with self.subTest(name):
                self.assertLessEqual(step["best_seconds"], step["median_seconds"])
                self.assertGreaterEqual(step["total_seconds"], step["average_seconds"])
                self.assertGreater(step["operations_per_second"], 0)

    def test_the_picture_is_the_same_every_time(self):
        with mock.patch("cv2.cvtColor", wraps=cv2.cvtColor) as convert:
            ImageDiagnostics().benchmark(width=64, height=48, iterations=1)
            calls_per_run = convert.call_count
            ImageDiagnostics().benchmark(width=64, height=48, iterations=1)
        first, second = convert.call_args_list[0][0][0], convert.call_args_list[calls_per_run][0][0]
        np.testing.assert_array_equal(first, second)

    def test_without_opencv_it_is_unavailable(self):
        with mock.patch("computer_diagnostics.image_diagnostics.try_import", return_value=(None, {"installed": False})):
            with self.assertRaisesRegex(Unavailable, "OpenCV is not installed"):
                ImageDiagnostics().benchmark()

    def test_opencv_info_leaves_out_the_build_text_unless_asked(self):
        plain = ImageDiagnostics().opencv_info()
        self.assertNotIn("build_information", plain)
        self.assertEqual({"installed", "version", "threads", "optimized", "opencl"} - set(plain), set())
        self.assertIn("General configuration", ImageDiagnostics().opencv_info(include_build=True)["build_information"])


class Commands(unittest.TestCase):
    def setUp(self):
        clear_cache()
        self.addCleanup(clear_cache)

    def test_a_command_that_works(self):
        result = run_command([sys.executable, "-c", "print('hi')"])
        self.assertEqual((result.ok, result.stdout, result.text, result.error), (True, "hi\n", "hi", None))

    def test_a_command_that_fails_says_so_and_its_error_text_is_not_a_result(self):
        result = run_command([sys.executable, "-c", "import sys; sys.stderr.write('bad'); sys.exit(3)"])
        self.assertEqual((result.ok, result.error, result.stderr, result.text), (False, "exit code 3", "bad", ""))

    def test_a_program_that_is_not_there(self):
        result = run_command(["definitely-not-a-program-xyz"])
        self.assertEqual((result.ok, result.error), (False, "not found"))

    def test_a_program_that_takes_too_long(self):
        result = run_command([sys.executable, "-c", "import time; time.sleep(5)"], timeout=0.3)
        self.assertEqual(result.ok, False)
        self.assertIn("timed out", result.error)

    def test_a_string_is_refused_so_nothing_can_reach_a_shell(self):
        with self.assertRaises(TypeError):
            run_command("ls -la")

    def test_an_answer_is_reused_for_a_short_while(self):
        with mock.patch("computer_diagnostics.commands.run", return_value=CommandResult(ok=True, stdout="x")) as fake:
            run_cached(["a", "b"])
            run_cached(["a", "b"])
            self.assertEqual(fake.call_count, 1)
            run_cached(["a", "other"])
            self.assertEqual(fake.call_count, 2)
            with mock.patch("time.monotonic", return_value=time.monotonic() + 60):
                run_cached(["a", "b"])  # too old
            self.assertEqual(fake.call_count, 3)


class SaveJson(unittest.TestCase):
    def test_it_reads_afresh_so_it_is_never_a_stale_report_from_summary(self):
        d = fast_diagnostics()
        d.image.benchmark = lambda: {"results": {}}
        d.summary()  # builds a report without the speed test
        with tempfile.TemporaryDirectory() as tmp:
            path = d.save_json(os.path.join(tmp, "report.json"))
            with open(path, encoding="utf-8") as file:
                saved = json.load(file)
        self.assertEqual(saved["sections"]["image_processing_benchmark"]["status"], "ok")

    def test_it_takes_the_options_of_a_report(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = fast_diagnostics().save_json(os.path.join(tmp, "r.json"), include_benchmark=False, sections=["memory"])
            with open(path, encoding="utf-8") as file:
                saved = json.load(file)
        self.assertEqual(list(saved["sections"]), ["memory"])
        self.assertFalse(saved["options"]["include_benchmark"])


class Privacy(unittest.TestCase):
    def test_credentials_in_proxy_addresses_are_hidden(self):
        for original, expected in (
            ("http://alice:s3cret@proxy.corp:8080", "http://***@proxy.corp:8080"),
            ("alice:s3cret@proxy.corp:8080", "***@proxy.corp:8080"),
            ("http://alice:p@ss@proxy.corp:8080", "http://***@proxy.corp:8080"),  # an @ inside the password
            ("HTTPS://bob@proxy.corp", "HTTPS://***@proxy.corp"),
            ("http://proxy.corp:8080", "http://proxy.corp:8080"),  # nothing to hide
            ("http://proxy.corp:8080/a@b", "http://proxy.corp:8080/a@b"),  # an @ in the path is not a login
            ("localhost,127.0.0.1", "localhost,127.0.0.1"),
            ("", ""),
            (None, None),
        ):
            with self.subTest(original=original):
                self.assertEqual(hide_credentials(original), expected)

    def test_the_home_directory_shows_as_a_tilde(self):
        with mock.patch("os.path.expanduser", return_value="/home/alice"):
            self.assertEqual(hide_home("/home/alice/data:/usr/bin"), "~/data:/usr/bin")
            self.assertEqual(hide_home("/home/alice/data", include_private=True), "/home/alice/data")
            self.assertEqual(hide_home("/usr/bin"), "/usr/bin")
            self.assertIsNone(hide_home(None))
        with mock.patch("os.path.expanduser", return_value="/"):
            self.assertEqual(hide_home("/usr/bin"), "/usr/bin")  # a home of "/" would rewrite every path

    def test_proxy_settings_never_carry_passwords_and_lower_case_is_read(self):
        upper = {"HTTPS_PROXY": "http://alice:s3cret@proxy.corp:8080"}
        lower = {"http_proxy": "bob:hunter2@proxy2.corp:3128"}
        with mock.patch.dict(os.environ, {**upper, **lower}):
            os.environ.pop("HTTP_PROXY", None)
            os.environ.pop("https_proxy", None)
            for private in (False, True):  # even when the user asks for private details
                info = EnvironmentDiagnostics().environment_info(include_private=private)
                self.assertEqual(info["https_proxy"], "http://***@proxy.corp:8080")
                self.assertEqual(info["http_proxy"], "***@proxy2.corp:3128")
                self.assertNotIn("s3cret", json.dumps(info))
                self.assertNotIn("hunter2", json.dumps(info))

    def test_environment_details_are_only_included_when_asked(self):
        plain = EnvironmentDiagnostics().environment_info()
        self.assertFalse({"home", "user"} & set(plain))
        private = EnvironmentDiagnostics().environment_info(include_private=True)
        self.assertEqual(private["home"], os.environ.get("HOME"))

    def test_paths_in_the_environment_report_hide_the_home_directory(self):
        home = os.path.expanduser("~")
        with mock.patch.dict(os.environ, {"VIRTUAL_ENV": f"{home}/project/.venv", "PATH": f"{home}/bin:/usr/bin"}):
            info = EnvironmentDiagnostics().environment_info()
            self.assertEqual((info["virtual_environment"], info["path"]), ("~/project/.venv", "~/bin:/usr/bin"))
            info = EnvironmentDiagnostics().environment_info(include_private=True)
            self.assertEqual(info["virtual_environment"], f"{home}/project/.venv")
        self.assertEqual(EnvironmentDiagnostics().filesystem_info()["home"]["path"], "~")
        self.assertEqual(EnvironmentDiagnostics().filesystem_info(include_private=True)["home"]["path"], home)

    def test_system_info_leaves_out_who_and_where_unless_asked(self):
        home = os.path.expanduser("~")
        with mock.patch.object(sys, "executable", f"{home}/venv/bin/python"):
            plain = SystemDiagnostics().system_info()
            private = SystemDiagnostics().system_info(include_private=True)
        self.assertFalse({"hostname", "user"} & set(plain))
        self.assertEqual(plain["python_executable"], "~/venv/bin/python")
        self.assertEqual(private["hostname"], socket.gethostname())
        self.assertEqual(private["python_executable"], f"{home}/venv/bin/python")

    @needs_psutil
    def test_network_report_has_no_hardware_address_and_no_ip_address_unless_asked(self):
        link = types.SimpleNamespace(family=psutil.AF_LINK, address="aa:bb:cc:dd:ee:ff", netmask=None, broadcast=None)
        ipv4 = types.SimpleNamespace(family=socket.AF_INET, address="192.168.1.20", netmask="255.255.255.0", broadcast="192.168.1.255")
        fake = types.SimpleNamespace(
            AF_LINK=psutil.AF_LINK,
            net_if_addrs=lambda: {"en0": [link, ipv4]},
            net_if_stats=lambda: {"en0": types.SimpleNamespace(isup=True, speed=1000)},
            net_io_counters=lambda pernic=True: {},
        )
        with mock.patch("computer_diagnostics.storage_network.psutil", fake):
            plain = StorageNetworkDiagnostics().network_info()
            private = StorageNetworkDiagnostics().network_info(include_private=True)
        self.assertEqual(plain["interfaces"]["en0"], {"status": True, "speed_mbps": 1000, "address_families": ["AF_INET"]})
        self.assertNotIn("hostname", plain)
        self.assertNotIn("192.168", json.dumps(plain))
        self.assertEqual(private["hostname"], socket.gethostname())
        self.assertEqual([a["address"] for a in private["interfaces"]["en0"]["addresses"]], ["192.168.1.20"])
        self.assertNotIn("aa:bb:cc", json.dumps(private))  # never, even when asked


class RealMachine(unittest.TestCase):
    """The real report, on whatever computer runs the tests."""

    @classmethod
    def setUpClass(cls):
        cls.report = ComputerDiagnostics().full_report(include_benchmark=False)
        cls.text = json.dumps(cls.report, default=str)
        cls.sections = cls.report["sections"]

    def value(self, name):
        return self.sections[name]["value"]

    def test_every_section_is_there_and_none_failed(self):
        self.assertEqual(list(self.sections), list(SECTION_NAMES))
        self.assertEqual(self.report["sections_with_errors"], [])
        self.assertEqual(self.report["schema_version"], SCHEMA_VERSION)
        self.assertFalse(self.report["options"]["include_private"])
        for name, section in self.sections.items():
            self.assertIn(section["status"], ("ok", "missing", "skipped"), name)

    def test_no_camera_was_opened_and_the_speed_test_was_left_out(self):
        self.assertEqual(self.sections["camera"]["status"], "skipped")
        self.assertEqual(self.sections["image_processing_benchmark"]["status"], "skipped")

    def test_the_report_does_not_carry_the_home_directory_or_host_name(self):
        home = os.path.expanduser("~")
        if len(home) > 1:
            self.assertNotIn(home, self.text)
        self.assertNotIn("hostname", self.value("system"))
        self.assertNotIn("hostname", self.value("network"))
        host = socket.gethostname()
        if host.lower() != "localhost":
            self.assertNotIn(host, self.text)

    def test_no_serial_number_or_hardware_address_is_in_the_report(self):
        self.assertNotIn("serial", self.text.lower())
        self.assertNotIn("uuid", self.text.lower())
        self.assertIsNone(re.search(r"\b[0-9a-f]{2}(:[0-9a-f]{2}){5}\b", self.text.lower()), "a MAC address")

    def test_versions_come_from_package_metadata(self):
        packages = self.value("python_packages")
        self.assertEqual(packages["numpy"]["version"], np.__version__)
        self.assertTrue(packages["cv2"]["distribution"].startswith("opencv"))

    def test_the_processor_and_graphics_card_are_named_where_the_system_says_them(self):
        if platform.system() == "Darwin":
            self.assertNotIn((self.value("cpu")["model"] or "").lower(), ("", "arm", "arm64"))
            self.assertTrue(self.value("gpu")["gpus"], "system_profiler lists at least the built-in card")
            self.assertEqual(self.value("gpu")["gpus"][0]["source"], "system_profiler")
            self.assertTrue(self.value("display")["displays"])
            self.assertEqual(len(self.value("storage")["partitions"]), len({p["mountpoint"] for p in self.value("storage")["partitions"]}))
        if platform.machine().lower() in ("arm64", "aarch64"):
            self.assertTrue(self.value("cpu_features")["simd"]["NEON"])

    def test_the_overall_cpu_usage_is_the_mean_of_the_cores(self):
        cpu = self.value("cpu")
        per_core = cpu["per_core_usage"]
        self.assertEqual(cpu["usage_percent"], round(sum(per_core) / len(per_core), 1))

    def test_the_report_is_smaller_without_the_raw_text(self):
        self.assertNotIn("build_information", self.value("opencv"))
        self.assertLess(len(self.text), 30_000)

    def run_module(self, *arguments):
        done = subprocess.run([sys.executable, "-m", "computer_diagnostics", *arguments], cwd=REPO_ROOT, capture_output=True, text=True, timeout=180)
        self.assertEqual(done.returncode, 0, done.stderr)
        return json.loads(done.stdout)  # would fail if anything else was printed to stdout

    def test_python_dash_m_prints_only_json_on_stdout(self):
        report = self.run_module("--no-benchmark", "--only", "system,cpu,memory,camera,image_processing_benchmark")
        self.assertEqual(list(report["sections"]), ["system", "cpu", "memory", "camera", "image_processing_benchmark"])
        self.assertEqual(report["sections"]["camera"]["status"], "skipped")
        self.assertEqual(report["sections"]["image_processing_benchmark"]["status"], "skipped")

    def test_python_dash_m_plan_lists_the_sections_and_runs_nothing(self):
        plan = self.run_module("--plan")
        self.assertEqual([s["name"] for s in plan["sections"]], list(SECTION_NAMES))
        self.assertFalse({s["name"]: s for s in plan["sections"]}["camera"]["included"])


class Packages(unittest.TestCase):
    def test_an_installed_package_is_found_with_its_pip_name_and_version(self):
        info = EnvironmentDiagnostics.package_info("numpy")
        self.assertTrue(info["installed"])
        self.assertEqual((info["distribution"], info["version"]), ("numpy", np.__version__))

    def test_a_missing_package_is_reported_as_missing(self):
        self.assertEqual(EnvironmentDiagnostics.package_info("no_such_package_xyz"),
                         {"installed": False, "version": None, "location": None})

    def test_looking_a_package_up_does_not_run_its_code(self):
        with tempfile.TemporaryDirectory() as tmp:
            package = Path(tmp, "exploding_package")
            package.mkdir()
            (package / "__init__.py").write_text("raise RuntimeError('imported')\n")
            sys.path.insert(0, tmp)
            importlib.invalidate_caches()
            try:
                info = EnvironmentDiagnostics.package_info("exploding_package")
                self.assertTrue(info["installed"])
                self.assertNotIn("exploding_package", sys.modules)
                module, problem = try_import("exploding_package")  # importing it is what fails
                self.assertIsNone(module)
                self.assertEqual(problem, {"installed": True, "importable": False, "error": "RuntimeError: imported"})
            finally:
                sys.path.remove(tmp)
                sys.modules.pop("exploding_package", None)
                importlib.invalidate_caches()

    def test_try_import(self):
        module, problem = try_import("json")
        self.assertIs(module, json)
        self.assertIsNone(problem)
        self.assertEqual(try_import("no_such_package_xyz"), (None, {"installed": False}))
        self.assertEqual(try_import("no_such_parent_xyz.child"), (None, {"installed": False}))


class Datasets(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)
        rng = np.random.default_rng(0)
        Image.fromarray(rng.integers(0, 255, (40, 60, 3), dtype=np.uint8)).save(self.dir / "small.png")
        Image.fromarray(rng.integers(0, 255, (30, 100, 3), dtype=np.uint8)).save(self.dir / "wide.png")
        big = self.dir / "cut_short.jpg"
        Image.fromarray(rng.integers(0, 255, (300, 400, 3), dtype=np.uint8)).save(big, quality=90)
        big.write_bytes(big.read_bytes()[: big.stat().st_size // 2])  # a download that stopped half way
        (self.dir / "garbage.png").write_bytes(os.urandom(500))
        (self.dir / "empty.jpg").write_bytes(b"")
        (self.dir / "notes.txt").write_text("not an image")

    def test_an_image_that_does_not_decode_is_not_counted_as_readable(self):
        info = ImageDiagnostics().dataset_info(self.dir)
        self.assertEqual(info["image_count"], 5)  # notes.txt is not an image
        self.assertEqual((info["readable"], info["unreadable"], info["check"]), (2, 3, "decode"))
        self.assertEqual({Path(p).name for p in info["unreadable_examples"]}, {"cut_short.jpg", "garbage.png", "empty.jpg"})
        self.assertEqual(info["formats"], {".png": 3, ".jpg": 2})

    def test_sizes_come_only_from_images_that_can_be_read(self):
        dims = ImageDiagnostics().dataset_info(self.dir)["dimensions"]
        self.assertEqual(dims, {"minimum_width": 60, "maximum_width": 100, "minimum_height": 30, "maximum_height": 40})

    def test_a_header_only_check_is_faster_but_misses_a_file_cut_short(self):
        info = ImageDiagnostics().dataset_info(self.dir, decode=False)
        self.assertEqual((info["readable"], info["unreadable"], info["check"]), (3, 2, "header"))
        self.assertEqual(info["dimensions"]["maximum_width"], 400)  # the cut-short jpeg still says how big it was

    def test_without_pillow_nothing_is_claimed_to_be_readable(self):
        with mock.patch("computer_diagnostics.image_diagnostics.try_import", return_value=(None, {"installed": False})):
            info = ImageDiagnostics().dataset_info(self.dir)
        self.assertEqual(info["image_count"], 5)
        self.assertEqual((info["readable"], info["unreadable"], info["check"]), (None, None, "none"))
        self.assertIsNone(info["dimensions"]["minimum_width"])
        self.assertIn("Pillow is not installed", info["note"])

    def test_the_list_of_unreadable_examples_is_capped(self):
        info = ImageDiagnostics().dataset_info(self.dir, max_examples=1)
        self.assertEqual((info["unreadable"], len(info["unreadable_examples"])), (3, 1))

    def test_recursive_or_not(self):
        sub = self.dir / "more"
        sub.mkdir()
        Image.fromarray(np.zeros((8, 8, 3), np.uint8)).save(sub / "deep.png")
        self.assertEqual(ImageDiagnostics().dataset_info(self.dir)["image_count"], 6)
        self.assertEqual(ImageDiagnostics().dataset_info(self.dir, recursive=False)["image_count"], 5)

    def test_a_missing_directory_or_a_file_is_an_error_not_an_empty_dataset(self):
        self.assertEqual(ImageDiagnostics().dataset_info(self.dir / "nope"), {"exists": False, "error": "Directory does not exist"})
        self.assertEqual(ImageDiagnostics().dataset_info(self.dir / "small.png"), {"exists": True, "error": "Not a directory"})


class OperatingSystem(unittest.TestCase):
    def name(self, system, **patches):
        with mock.patch("platform.system", return_value=system):
            managers = [mock.patch(target, **kwargs) for target, kwargs in patches.items()]
            for manager in managers:
                manager.start()
            self.addCleanup(lambda: [manager.stop() for manager in managers])
            return SystemDiagnostics.os_name()

    def test_each_system_gets_the_name_people_use(self):
        self.assertEqual(self.name("Darwin", **{"platform.mac_ver": {"return_value": ("26.4.1", ("", "", ""), "arm64")}}), "macOS 26.4.1")
        self.assertEqual(self.name("Windows", **{"platform.release": {"return_value": "11"}}), "Windows 11")
        self.assertEqual(self.name("FreeBSD"), "FreeBSD")

    def test_linux_uses_the_distributions_own_name(self):
        text = 'NAME="Ubuntu"\nPRETTY_NAME="Ubuntu 24.04.1 LTS"\nID=ubuntu\n'
        with mock.patch("platform.system", return_value="Linux"), mock.patch("builtins.open", mock.mock_open(read_data=text)):
            self.assertEqual(SystemDiagnostics.os_name(), "Ubuntu 24.04.1 LTS")
        with mock.patch("platform.system", return_value="Linux"), mock.patch("platform.release", return_value="6.8.0"), mock.patch("builtins.open", side_effect=OSError):
            self.assertEqual(SystemDiagnostics.os_name(), "Linux 6.8.0")

    def test_it_is_in_the_system_section(self):
        self.assertTrue(SystemDiagnostics().system_info()["os_name"])


class DiskOfAFolder(unittest.TestCase):
    def usage(self, total, used, free):
        gb = 1024 ** 3
        return types.SimpleNamespace(total=total * gb, used=used * gb, free=free * gb, percent=round(used / (used + free) * 100, 1))

    def test_a_folder_that_does_not_exist_yet_is_answered_from_the_nearest_one_above(self):
        with tempfile.TemporaryDirectory() as tmp:
            asked = []
            fake = types.SimpleNamespace(disk_usage=lambda path: (asked.append(path), self.usage(100, 40, 60))[1])
            with mock.patch("computer_diagnostics.storage_network.psutil", fake), mock.patch("platform.system", return_value="Linux"):
                info = StorageNetworkDiagnostics().disk_of(os.path.join(tmp, "not", "made", "yet"), include_private=True)
        self.assertEqual(asked, [os.path.realpath(tmp) if asked[0] != tmp else tmp])
        self.assertEqual((info["total_gb"], info["used_gb"], info["free_gb"], info["usage_percent"]), (100.0, 40.0, 60.0, 40.0))

    def test_the_path_hides_the_home_directory_unless_asked(self):
        home = os.path.expanduser("~")
        fake = types.SimpleNamespace(disk_usage=lambda path: self.usage(100, 40, 60))
        with mock.patch("computer_diagnostics.storage_network.psutil", fake):
            self.assertEqual(StorageNetworkDiagnostics().disk_of(f"{home}/models")["path"], "~/models")
            self.assertEqual(StorageNetworkDiagnostics().disk_of(f"{home}/models", include_private=True)["path"], f"{home}/models")

    def test_on_a_mac_used_is_what_is_not_free(self):
        # macOS: the volume you ask about says how much its own files take (12 GB), but the free space is the whole disk's.
        fake = types.SimpleNamespace(disk_usage=lambda path: self.usage(460, 12, 24))
        with mock.patch("computer_diagnostics.storage_network.psutil", fake), mock.patch("platform.system", return_value="Darwin"):
            info = StorageNetworkDiagnostics().disk_of("/")
        self.assertEqual((info["used_gb"], info["free_gb"], info["usage_percent"]), (436.0, 24.0, 94.8))

    def test_storage_answers_each_folder_asked_for_and_says_why_one_failed(self):
        asked = []

        def measure(path):
            asked.append(path)
            if len(asked) == 2:  # the second folder's disk can't be read
                raise PermissionError("no access")
            return self.usage(100, 10, 90)

        fake = types.SimpleNamespace(disk_partitions=lambda all=False: [], disk_usage=measure, disk_io_counters=lambda perdisk=True: {})
        with mock.patch("computer_diagnostics.storage_network.psutil", fake):
            info = StorageNetworkDiagnostics().storage_info(paths=["/data", "/locked"])
        self.assertEqual(info["paths"][0]["free_gb"], 90.0)
        self.assertEqual(info["paths"][1], {"path": "/locked", "error": "PermissionError: no access"})
        self.assertNotIn("paths", StorageNetworkDiagnostics().storage_info())

    def test_without_psutil_it_is_unavailable(self):
        with mock.patch("computer_diagnostics.storage_network.psutil", None):
            with self.assertRaisesRegex(Unavailable, "psutil"):
                StorageNetworkDiagnostics().disk_of("/")

    def test_a_disk_shared_by_volumes_reports_the_whole_disk_in_a_report(self):
        gb = 1024 ** 3
        volumes = {"/": (12, 24), "/System/Volumes/Data": (392, 24), "/System/Volumes/VM": (19, 24)}
        partitions = [("/dev/disk3s1s1", "/", "apfs"), ("/dev/disk3s5", "/System/Volumes/Data", "apfs"), ("/dev/disk3s6", "/System/Volumes/VM", "apfs")]
        usage = {m: types.SimpleNamespace(total=460 * gb, used=u * gb, free=f * gb, percent=round(u / (u + f) * 100, 1)) for m, (u, f) in volumes.items()}
        fake = types.SimpleNamespace(disk_partitions=lambda all=False: [types.SimpleNamespace(device=d, mountpoint=m, fstype=f) for d, m, f in partitions],
                                     disk_usage=lambda mountpoint: usage[mountpoint], disk_io_counters=lambda perdisk=True: {})
        with mock.patch("platform.system", return_value="Darwin"), mock.patch("computer_diagnostics.storage_network.psutil", fake):
            [disk] = StorageNetworkDiagnostics().storage_info()["partitions"]
        self.assertEqual((disk["total_gb"], disk["free_gb"], disk["used_gb"], disk["usage_percent"]), (460.0, 24.0, 436.0, 94.8))  # not the system volume's 12 GB, 2.6%


class ModelSpeed(unittest.TestCase):
    """The benchmark that times a real model. Fakes stand in for PyTorch and Ultralytics, so it takes no time."""

    def fakes(self, cuda=False, mps=True, predict_fails_on=(), flops=6.6):
        calls = []

        class FakeYolo:
            def __init__(self, config):
                calls.append(("build", config))
                self.model = object()

            def predict(self, image, device, imgsz, verbose):
                calls.append(("predict", device))
                if device in predict_fails_on:
                    raise RuntimeError(f"{device} broke")
                time.sleep(0.002)

        def get_flops(model, imgsz):
            if flops is None:
                raise RuntimeError("thop missing")
            return flops

        torch = types.SimpleNamespace(
            cuda=types.SimpleNamespace(is_available=lambda: cuda, get_device_name=lambda i: "NVIDIA RTX"),
            backends=types.SimpleNamespace(mps=types.SimpleNamespace(is_available=lambda: mps)),
            get_num_threads=lambda: 7,
        )
        ultralytics = types.SimpleNamespace(YOLO=FakeYolo)
        modules = {"ultralytics": ultralytics, "ultralytics.utils": types.SimpleNamespace(), "ultralytics.utils.torch_utils": types.SimpleNamespace(get_flops=get_flops)}

        def fake_try_import(name):
            return {"torch": (torch, None), "ultralytics": (ultralytics, None)}[name]

        return calls, modules, fake_try_import

    def run_benchmark(self, **kwargs):
        options = {key: kwargs.pop(key) for key in ("cuda", "mps", "predict_fails_on", "flops") if key in kwargs}
        calls, modules, fake_try_import = self.fakes(**options)
        with mock.patch.dict(sys.modules, modules), mock.patch.dict(os.environ, {}, clear=False), \
                mock.patch("computer_diagnostics.image_diagnostics.try_import", fake_try_import):
            result = ImageDiagnostics().inference_benchmark(**kwargs)
            offline = os.environ.get("YOLO_OFFLINE")
        return result, calls, offline

    def test_the_processor_and_the_apple_gpu_are_timed_after_a_warm_up(self):
        result, calls, _ = self.run_benchmark(runs=4)
        self.assertEqual([d["device"] for d in result["devices"]], ["cpu", "mps"])
        self.assertEqual([c[1] for c in calls if c[0] == "predict"].count("cpu"), 2 + 4)  # two to warm up, then the timed runs
        self.assertEqual([c[1] for c in calls if c[0] == "predict"].count("mps"), 2 + 4)
        self.assertEqual(calls[0], ("build", "yolo11n.yaml"))  # from the shipped config: no weights are downloaded
        self.assertEqual((result["model"], result["image_size"], result["model_gflops"], result["torch_threads"]), ("yolo11n", 640, 6.6, 7))

    def test_effective_speed_is_the_models_own_arithmetic_over_the_time(self):
        result, _, _ = self.run_benchmark(runs=3)
        for device in result["devices"]:
            self.assertGreater(device["median_ms"], 0)
            self.assertLessEqual(device["best_ms"], device["median_ms"])
            self.assertAlmostEqual(device["effective_gflops"], 6.6 / (device["median_ms"] / 1000), delta=device["effective_gflops"] * 0.02)

    def test_an_nvidia_card_is_used_when_there_is_one_and_named(self):
        result, _, _ = self.run_benchmark(runs=3, cuda=True, mps=False)
        self.assertEqual([(d["device"], d["name"]) for d in result["devices"]], [("cpu", "Processor"), ("cuda", "NVIDIA RTX")])

    def test_no_graphics_card_means_only_the_processor(self):
        result, _, _ = self.run_benchmark(runs=3, cuda=False, mps=False)
        self.assertEqual([d["device"] for d in result["devices"]], ["cpu"])

    def test_a_device_that_fails_is_reported_and_the_others_still_are(self):
        result, _, _ = self.run_benchmark(runs=3, predict_fails_on=("mps",))
        cpu, mps = result["devices"]
        self.assertIn("median_ms", cpu)
        self.assertEqual(mps["error"], "RuntimeError: mps broke")
        self.assertNotIn("median_ms", mps)

    def test_a_time_budget_stops_a_slow_device_but_at_least_three_runs_are_kept(self):
        result, _, _ = self.run_benchmark(runs=50, budget_seconds=0)
        self.assertEqual(result["devices"][0]["runs"], 3)

    def test_without_the_models_arithmetic_only_the_times_are_given(self):
        result, _, _ = self.run_benchmark(runs=3, flops=None)
        self.assertIsNone(result["model_gflops"])
        self.assertIsNone(result["devices"][0]["effective_gflops"])
        self.assertIn("median_ms", result["devices"][0])

    def test_ultralytics_is_told_not_to_look_for_the_internet(self):
        # Importing it does DNS lookups for an "am I online" check unless YOLO_OFFLINE is true.
        _, _, offline = self.run_benchmark(runs=3)
        self.assertEqual(offline, "true")

    def test_missing_or_broken_software_makes_the_section_unavailable(self):
        for missing, problem, message in (("torch", {"installed": False}, "PyTorch is not installed"),
                                          ("ultralytics", {"installed": False}, "Ultralytics is not installed"),
                                          ("ultralytics", {"installed": True, "importable": False, "error": "OSError: no libtorch"}, "OSError: no libtorch")):
            _, _, fake_try_import = self.fakes()

            def broken(name, missing=missing, problem=problem, real=fake_try_import):
                return (None, problem) if name == missing else real(name)

            with self.subTest(missing=missing, problem=problem), mock.patch("computer_diagnostics.image_diagnostics.try_import", broken):
                with self.assertRaisesRegex(Unavailable, message):
                    ImageDiagnostics().inference_benchmark()

    def test_it_needs_at_least_one_run(self):
        with self.assertRaisesRegex(ValueError, "at least 1"):
            ImageDiagnostics().inference_benchmark(runs=0)

    def test_the_full_report_leaves_it_out_unless_asked(self):
        d = fast_diagnostics()
        d.image.inference_benchmark = mock.Mock(side_effect=AssertionError("it ran"))
        report = d.full_report(include_benchmark=False)
        self.assertEqual(report["sections"]["inference_benchmark"]["status"], "skipped")
        self.assertIn("only runs when asked for", report["sections"]["inference_benchmark"]["message"])
        d.image.inference_benchmark = lambda: {"devices": []}
        report = d.full_report(include_benchmark=False, include_inference_benchmark=True)
        self.assertEqual(report["sections"]["inference_benchmark"]["status"], "ok")
        self.assertTrue(report["options"]["include_inference_benchmark"])

    def test_the_plan_says_what_it_would_do(self):
        by_name = {s["name"]: s for s in ComputerDiagnostics().plan()["sections"]}
        self.assertFalse(by_name["inference_benchmark"]["included"])
        on = {s["name"]: s for s in ComputerDiagnostics().plan(include_inference_benchmark=True)["sections"]}
        self.assertTrue(on["inference_benchmark"]["included"])
        self.assertTrue(any("import ultralytics" in run and "internet check switched off" in run for run in on["inference_benchmark"]["runs"]))


class Options(unittest.TestCase):
    def test_folders_for_disk_space_reach_the_storage_section_and_are_echoed_with_the_home_hidden(self):
        home = os.path.expanduser("~")
        d = fast_diagnostics()
        d.storage_network.storage_info = mock.Mock(return_value={"partitions": [], "io": {}})
        report = d.full_report(include_benchmark=False, disk_paths=[f"{home}/models"], sections=["storage"])
        d.storage_network.storage_info.assert_called_once_with(include_internal=False, paths=[f"{home}/models"], include_private=False)
        self.assertEqual(report["options"]["disk_paths"], ["~/models"])
        self.assertNotIn(home, json.dumps(report))

    def test_the_plan_echoes_them_too(self):
        home = os.path.expanduser("~")
        self.assertEqual(ComputerDiagnostics().plan(disk_paths=[f"{home}/models"])["options"]["disk_paths"], ["~/models"])

    def test_ultralytics_is_among_the_packages_looked_up(self):
        self.assertIn("ultralytics", EnvironmentDiagnostics().python_packages())


class Cli(unittest.TestCase):
    DEFAULTS = {"include_benchmark": True, "include_cameras": False, "include_private": False, "include_raw": False, "sections": None,
                "disk_paths": None, "include_inference_benchmark": False}

    def run_cli(self, *argv):
        calls = []

        def fake_full_report(self_, **options):
            calls.append(("report", options))
            self_.results = {"schema_version": 1, "sections": {"system": {"status": "ok", "value": {"os": "TestOS", "os_release": "1"}}}}
            return self_.results

        def fake_plan(self_, **options):
            calls.append(("plan", options))
            return {"schema_version": 1, "sections": []}

        out = io.StringIO()
        with mock.patch.object(ComputerDiagnostics, "full_report", fake_full_report), mock.patch.object(ComputerDiagnostics, "plan", fake_plan), \
                contextlib.redirect_stdout(out):
            code = cli.main(list(argv))
        return code, out.getvalue(), calls

    def test_defaults_are_the_safe_choices(self):
        code, out, calls = self.run_cli()
        self.assertEqual(code, 0)
        self.assertEqual(calls, [("report", self.DEFAULTS)])
        self.assertEqual(json.loads(out)["sections"]["system"]["value"]["os"], "TestOS")

    def test_flags_switch_things_on_and_off(self):
        _, _, calls = self.run_cli("--no-benchmark", "--cameras", "--private", "--raw")
        self.assertEqual(calls, [("report", {"include_benchmark": False, "include_cameras": True, "include_private": True, "include_raw": True, "sections": None,
                                             "disk_paths": None, "include_inference_benchmark": False})])

    def test_the_model_speed_test_and_disk_folders_are_passed_on(self):
        _, _, calls = self.run_cli("--inference-benchmark", "--disk-of", "/models", "--disk-of", "/data")
        self.assertEqual(calls[0][1]["include_inference_benchmark"], True)
        self.assertEqual(calls[0][1]["disk_paths"], ["/models", "/data"])

    def test_only_takes_a_comma_separated_list(self):
        _, _, calls = self.run_cli("--only", "cpu, memory,gpu")
        self.assertEqual(calls[0][1]["sections"], ["cpu", "memory", "gpu"])

    def test_plan_prints_the_plan_and_reads_nothing(self):
        code, out, calls = self.run_cli("--plan", "--cameras", "--only", "camera")
        self.assertEqual((code, [kind for kind, _ in calls]), (0, ["plan"]))
        self.assertEqual(calls[0][1]["include_cameras"], True)
        self.assertEqual(calls[0][1]["sections"], ["camera"])
        self.assertEqual(json.loads(out), {"schema_version": 1, "sections": []})

    def test_summary_prints_text_not_json(self):
        _, out, _ = self.run_cli("--summary")
        self.assertIn("COMPUTER DIAGNOSTICS", out)
        self.assertIn("OS: TestOS 1", out)

    def test_output_writes_a_file_and_prints_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = os.path.join(tmp, "report.json")
            code, out, _ = self.run_cli("--output", target)
            self.assertEqual((code, out), (0, ""))
            with open(target, encoding="utf-8") as file:
                self.assertEqual(json.load(file)["sections"]["system"]["value"]["os"], "TestOS")

    def test_an_unknown_section_name_is_a_usage_error_not_a_crash(self):
        errors = io.StringIO()
        with contextlib.redirect_stderr(errors), self.assertRaises(SystemExit) as caught:
            cli.main(["--plan", "--only", "cpu,nope"])
        self.assertEqual(caught.exception.code, 2)
        self.assertIn("Unknown section(s): nope", errors.getvalue())


if __name__ == "__main__":
    unittest.main()
