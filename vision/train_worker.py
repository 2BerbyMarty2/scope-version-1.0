"""Trains a YOLO detection model for one run of the local S.C.O.P.E. server.

    python -m vision.train_worker [--resume] RUN_DIR

Started from the repository root as its own process, with stdout and stderr in RUN_DIR/log.txt. It reads
RUN_DIR/config.json, keeps RUN_DIR/status.json up to date (the shape is `workerStatusSchema` in
shared/src/trainingSchema.ts) and stops when RUN_DIR/cancel appears or on SIGTERM. Nothing is downloaded or
sent anywhere. With --resume it goes on from RUN_DIR/train/weights/last.pt and keeps the earlier metrics. The weights named in the config must already have been checked: loading a .pt file can run code.
"""

import datetime
import hashlib
import json
import math
import os
import platform
import shutil
import signal
import socket
import sys
import threading
import traceback

SPLITS = ("train", "val", "test")
HEARTBEAT_SECONDS = 5
# Room for checkpoints, label caches and logs on top of the dataset copy.
SPARE_BYTES = 200 * 1024 * 1024
METRIC_KEYS = {
    "boxLoss": "train/box_loss", "clsLoss": "train/cls_loss", "dflLoss": "train/dfl_loss",
    "precision": "metrics/precision(B)", "recall": "metrics/recall(B)",
    "map50": "metrics/mAP50(B)", "map5095": "metrics/mAP50-95(B)",
}


class Refused(Exception):
    """Something the user has to be told; the message is shown as it is."""


class Cancelled(BaseException):
    """Not an Exception, so that no library code swallows it."""


def _now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class Status:
    """status.json. Every change is written at once, and a heartbeat keeps `updatedAt` fresh."""

    def __init__(self, run_dir, resume=False):
        self.path = os.path.join(run_dir, "status.json")
        self._lock = threading.Lock()
        self._stopped = threading.Event()
        self._thread = None
        started = _now()
        self.data = {
            "state": "running", "startedAt": started, "finishedAt": None, "updatedAt": started,
            "epoch": 0, "device": None, "metrics": [], "error": None,
            "versions": {"python": platform.python_version()}, "best": None,
        }
        if resume:
            self._keep_earlier()

    def _keep_earlier(self):
        """What the run had done before, from the status.json the server has reset for this resume."""
        try:
            with open(self.path, encoding="utf-8") as file:
                earlier = json.load(file)
            for key in ("startedAt", "epoch", "metrics", "resumedFromEpoch"):
                if key in earlier:
                    self.data[key] = earlier[key]
        except (OSError, ValueError, TypeError):
            print("Could not read the earlier status.json.", file=sys.stderr)

    def write(self, **changes):
        with self._lock:
            self.data.update(changes)
            self.data["updatedAt"] = _now()
            temporary = self.path + ".tmp"
            with open(temporary, "w", encoding="utf-8") as file:
                json.dump(self.data, file, allow_nan=False)
            os.replace(temporary, self.path)

    def add_epoch(self, entry):
        # A resumed run may redo an epoch that had been reported but not saved.
        earlier = [done for done in self.data["metrics"] if done["epoch"] < entry["epoch"]]
        self.write(epoch=entry["epoch"], metrics=[*earlier, entry])

    def start_heartbeat(self):
        def beat():
            while not self._stopped.wait(HEARTBEAT_SECONDS):
                try:
                    self.write()
                except OSError as error:
                    print(f"Could not update status.json: {error!r}", file=sys.stderr)

        self._thread = threading.Thread(target=beat, daemon=True)
        self._thread.start()

    def finish(self, state, **changes):
        self._stopped.set()
        if self._thread:
            self._thread.join()
        finished = _now()
        self.write(state=state, finishedAt=finished, **changes)


def _number(value):
    """A finite float, or None."""
    try:
        value = float(value)
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) else None


def epoch_metrics(epoch, values):
    """One entry of `metrics`, from Ultralytics' names."""
    return {"epoch": epoch, **{key: _number(values.get(name)) for key, name in METRIC_KEYS.items()}}


def pick_device(choice, cuda, mps):
    """An explicit choice is never changed."""
    if choice == "cpu":
        return "cpu"
    if choice not in ("auto", "gpu"):
        raise Refused(f"Unknown device: {choice}.")
    if cuda:
        return "cuda"
    if mps:
        return "mps"
    if choice == "gpu":
        raise Refused("No graphics card that PyTorch can use was found. Choose Auto or CPU instead.")
    return "cpu"


def read_config(run_dir):
    try:
        with open(os.path.join(run_dir, "config.json"), encoding="utf-8") as file:
            config = json.load(file)
        for key in ("dataset", "weights", "device"):
            if not isinstance(config[key], str):
                raise ValueError(key)
        for key, least in (("epochs", 1), ("imageSize", 32), ("batch", 1), ("seed", 0)):
            if type(config[key]) is not int or config[key] < least:
                raise ValueError(key)
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise Refused("The run's settings file is missing or damaged.") from error
    return config


def _plain_name(name):
    return isinstance(name, str) and name not in ("", ".", "..") and "/" not in name and "\\" not in name


def read_manifest(source):
    """The export's manifest, checked far enough that its file names are safe to use."""
    if not os.path.isdir(source):
        raise Refused("The dataset folder is no longer available.")
    try:
        with open(os.path.join(source, "manifest.json"), "rb") as file:
            raw = file.read()
        manifest = json.loads(raw)
        classes = [entry["name"] for entry in manifest["classes"]]
        images = manifest["images"]
        for image in images:
            if image["split"] not in SPLITS or not _plain_name(image["file"]) or not isinstance(image["sha256"], str):
                raise ValueError("image entry")
        if not classes or not all(isinstance(name, str) for name in classes):
            raise ValueError("classes")
    except FileNotFoundError as error:
        raise Refused("The dataset has no manifest.json. Export it again.") from error
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise Refused("The dataset's manifest.json cannot be read. Export it again.") from error
    for split, wanted in (("train", "training"), ("val", "validation")):
        if not any(image["split"] == split for image in images):
            raise Refused(f"The dataset has no {wanted} images. Export it again with a {wanted} split.")
    return raw, classes, images


def _label_name(image):
    return os.path.splitext(image["file"])[0] + ".txt"


def copy_dataset(source, target, classes, images, spare, check=lambda: None):
    """Copies the files the manifest lists into `target` and checks them. The source is only read."""
    files = []
    for image in images:
        files.append((image, os.path.join("images", image["split"], image["file"])))
        files.append((image, os.path.join("labels", image["split"], _label_name(image))))
    size = 0
    for _, relative in files:
        check()
        path = os.path.join(source, relative)
        if not os.path.isfile(path):
            raise Refused(f"The dataset is missing {relative}. Export it again.")
        size += os.path.getsize(path)
    parent = os.path.dirname(target)
    if shutil.disk_usage(parent).free < size + spare:
        raise Refused(f"There is not enough free disk space. About {(size + spare) // (1 << 20) + 1} MB is needed.")

    for split in {image["split"] for image in images}:
        os.makedirs(os.path.join(target, "images", split), exist_ok=True)
        os.makedirs(os.path.join(target, "labels", split), exist_ok=True)
    training_boxes = 0
    for image, relative in files:
        check()
        with open(os.path.join(source, relative), "rb") as file:
            data = file.read()
        if relative.startswith("images"):
            if hashlib.sha256(data).hexdigest() != image["sha256"]:
                raise Refused(f"{image['file']} has changed since the dataset was exported. Export it again.")
        else:
            boxes = _count_boxes(data, len(classes), relative)
            if image["split"] == "train":
                training_boxes += boxes
        with open(os.path.join(target, relative), "wb") as file:
            file.write(data)
    if not training_boxes:
        raise Refused("The training images have no boxes, so there is nothing to learn from.")

    # Written here rather than copied: Ultralytics runs a `download:` entry of a data.yaml as code.
    lines = [f"{split}: images/{split}" for split in SPLITS if any(image["split"] == split for image in images)]
    lines += ["names:"] + [f"  {index}: {json.dumps(name)}" for index, name in enumerate(classes)]
    with open(os.path.join(target, "data.yaml"), "w", encoding="utf-8") as file:
        file.write("\n".join(lines) + "\n")


def _count_boxes(data, classes, relative):
    try:
        rows = [line.split() for line in data.decode("utf-8").splitlines() if line.strip()]
        for row in rows:
            values = [float(value) for value in row[1:]]
            if len(values) != 4 or not 0 <= int(row[0]) < classes or not all(0 <= value <= 1 for value in values):
                raise ValueError(row)
    except ValueError as error:
        raise Refused(f"The dataset's {relative} is not a valid label file. Export it again.") from error
    return len(rows)


def block_network():
    """Refuses internet connections from this process, whatever a library tries."""

    def refuse(*_args, **_kwargs):
        raise OSError("The training worker does not use the network.")

    def guard(real):
        def connect(sock, address):
            if sock.family in (socket.AF_INET, socket.AF_INET6):
                refuse()
            return real(sock, address)

        return connect

    socket.getaddrinfo = refuse
    socket.socket.connect = guard(socket.socket.connect)
    socket.socket.connect_ex = guard(socket.socket.connect_ex)


def _import_libraries(run_dir):
    # All of these have to be set before Ultralytics is imported.
    os.environ["YOLO_OFFLINE"] = "true"
    os.environ["YOLO_AUTOINSTALL"] = "false"
    # Its own settings and cache files, so the user's (and any logger switched on there) are not used.
    os.environ["YOLO_CONFIG_DIR"] = os.path.join(run_dir, "ultralytics")
    os.environ.pop("ULTRALYTICS_API_KEY", None)
    os.makedirs(os.environ["YOLO_CONFIG_DIR"], exist_ok=True)
    block_network()
    try:
        import torch
        import ultralytics
        from ultralytics import YOLO
        from ultralytics.data import utils as data_utils
        from ultralytics.utils import SETTINGS, callbacks, checks, downloads
    except ImportError as error:
        package = (error.name or "Ultralytics").split(".")[0]
        raise Refused(f"Install {package} in the local Python environment to train a model.") from error

    def no_download(*args, **kwargs):
        raise RuntimeError(f"A download was attempted and refused: {args[:1] or kwargs.get('url')}")

    # The dataset check fetches a font for plots when the computer lacks it, and plots are off.
    data_utils.check_font = checks.check_font = lambda *args, **kwargs: None
    # safe_download falls back to the curl program, which the socket block would not stop.
    downloads.safe_download = data_utils.safe_download = no_download
    # No experiment loggers (W&B, MLflow, Comet, ...) and no HUB.
    callbacks.add_integration_callbacks = lambda instance: None
    SETTINGS.update({key: False for key, value in SETTINGS.items() if type(value) is bool})
    return torch, ultralytics, YOLO


def _train(run_dir, status, check, resume=False):
    config = read_config(run_dir)
    source = os.path.realpath(config["dataset"])
    if os.path.commonpath([source, run_dir]) == run_dir:
        raise Refused("The dataset cannot be inside the run's own folder.")
    weights = config["weights"]
    if not os.path.isabs(weights) or not weights.lower().endswith(".pt") or not os.path.isfile(weights):
        raise Refused("The base weights file was not found.")
    # Ultralytics drops apostrophes from a path, and then may try to download a model with that file name.
    if "'" in weights or "'" in run_dir:
        raise Refused("Training cannot run from a folder with an apostrophe in its path.")

    last = os.path.join(run_dir, "train", "weights", "last.pt")
    if resume:
        if not os.path.isfile(last) or not os.path.getsize(last):
            raise Refused("This run has no checkpoint to resume from.")
        weights = last

    check()
    raw, classes, images = read_manifest(source)
    copy_of_manifest = os.path.join(run_dir, "manifest.json")
    if resume:
        try:
            with open(copy_of_manifest, "rb") as file:
                unchanged = file.read() == raw
        except OSError:
            unchanged = False
        if not unchanged:
            raise Refused("The dataset has changed since this run started, so the run cannot go on.")
    else:
        with open(copy_of_manifest, "wb") as file:
            file.write(raw)
    dataset = os.path.join(run_dir, "dataset")
    shutil.rmtree(dataset, ignore_errors=True)
    # A checkpoint holds the weights, their average and the optimizer, and there are two of them.
    spare = SPARE_BYTES + 10 * os.path.getsize(weights)
    copy_dataset(source, dataset, classes, images, spare, check)

    check()
    # Anything a library writes to the current folder stays in the run.
    os.chdir(run_dir)
    torch, ultralytics, YOLO = _import_libraries(run_dir)
    status.write(versions={**status.data["versions"], "torch": str(torch.__version__),
                           "ultralytics": ultralytics.__version__})
    check()
    mps = getattr(torch.backends, "mps", None)
    device = pick_device(config["device"], torch.cuda.is_available(), mps is not None and mps.is_available())
    status.write(device=device)

    try:
        model = YOLO(weights)
        task = model.task
    except Exception as error:
        traceback.print_exc()
        raise Refused("The base weights could not be loaded. The file may be damaged or not a YOLO model.") from error
    if task != "detect":
        raise Refused("Only object detection models can be trained for now.")

    _add_callbacks(model, status, check, device)
    check()
    if resume:
        # Everything else comes from the checkpoint, including where the results go.
        model.train(resume=True, data=os.path.join(dataset, "data.yaml"), imgsz=config["imageSize"],
                    batch=config["batch"], device=0 if device == "cuda" else device)
        return
    model.train(
        data=os.path.join(dataset, "data.yaml"), epochs=config["epochs"], imgsz=config["imageSize"],
        batch=config["batch"], device=0 if device == "cuda" else device, seed=config["seed"],
        project=run_dir, name="train", exist_ok=True,
        # The AMP check downloads a model, plots can download fonts, and workers are extra processes to stop.
        amp=False, plots=False, workers=0,
    )


def _add_callbacks(model, status, check, device):
    pending = {}

    def stop_if_asked(_):
        check()

    def check_device(trainer):
        check()
        if trainer.device.type != device:
            raise Refused(f"Training would have run on {trainer.device.type} instead of {device}, so it was stopped.")

    def keep_losses(trainer):
        check()
        pending.clear()
        pending.update(trainer.label_loss_items(trainer.tloss, prefix="train"))

    def record_epoch(trainer):
        # Also called after the final validation of the best weights, which is not another epoch.
        if pending:
            status.add_epoch(epoch_metrics(trainer.epoch + 1, {**pending, **(trainer.metrics or {})}))
            pending.clear()
        check()

    model.add_callback("on_pretrain_routine_start", check_device)
    for event in ("on_pretrain_routine_end", "on_train_start", "on_train_epoch_start", "on_train_batch_start",
                  "on_train_batch_end", "on_val_batch_start"):
        model.add_callback(event, stop_if_asked)
    model.add_callback("on_train_epoch_end", keep_losses)
    # Recorded as soon as its checkpoint is saved, so the metrics and last.pt agree.
    model.add_callback("on_model_save", record_epoch)
    model.add_callback("on_fit_epoch_end", record_epoch)


def _best_weights(run_dir):
    for name in ("best.pt", "last.pt"):
        relative = f"train/weights/{name}"
        path = os.path.join(run_dir, *relative.split("/"))
        if os.path.isfile(path) and os.path.getsize(path):
            return relative
    return None


def _explain(error):
    text = str(error)
    if isinstance(error, MemoryError) or "out of memory" in text.lower():
        return "The computer ran out of memory. Try a smaller batch size or image size, or a smaller model."
    if isinstance(error, ImportError):
        return f"Install {error.name or 'the missing package'} in the local Python environment to train a model."
    if "No space left on device" in text:
        return "The disk is full."
    first = text.strip().splitlines()[0][:300] if text.strip() else type(error).__name__
    return f"Training failed: {first}"


def run(run_dir, resume=False):
    """Does the run and gives its final state."""
    run_dir = os.path.realpath(run_dir)
    status = Status(run_dir, resume)
    status.write()
    status.start_heartbeat()

    terminated = threading.Event()
    for name in ("SIGTERM", "SIGINT"):
        signal.signal(getattr(signal, name), lambda *_: terminated.set())
    cancel_file = os.path.join(run_dir, "cancel")

    def cancel_asked():
        return terminated.is_set() or os.path.exists(cancel_file)

    def check():
        if cancel_asked():
            raise Cancelled()

    state, message = "completed", None
    try:
        check()
        _train(run_dir, status, check, resume)
    except Cancelled:
        state = "cancelled"
    except Refused as refusal:
        state, message = "failed", str(refusal)
        print(message, file=sys.stderr)
    except BaseException as error:  # the run must end with a state whatever went wrong
        traceback.print_exc()
        state, message = ("cancelled", None) if cancel_asked() else ("failed", _explain(error))
    finally:
        # The copy and Ultralytics' settings are only needed while training.
        for name in ("dataset", "ultralytics"):
            shutil.rmtree(os.path.join(run_dir, name), ignore_errors=True)

    best = _best_weights(run_dir) if state != "failed" else None
    if state == "completed" and best is None:
        state, message = "failed", "Training finished without saving any weights. See the log for details."
    status.finish(state, error=message, best=best)
    return state


def main():
    args = sys.argv[1:]
    resume = args[:1] == ["--resume"]
    if resume:
        args = args[1:]
    if len(args) != 1 or not os.path.isdir(args[0]):
        print("Usage: python -m vision.train_worker [--resume] RUN_DIR", file=sys.stderr)
        return 2
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(line_buffering=True)
    return 1 if run(args[0], resume) == "failed" else 0


if __name__ == "__main__":
    sys.exit(main())
