"""
Module: video_stream.py
Description: Streams a local video file back to the browser as MJPEG, running
each frame through the YOLO model first so bounding boxes are visible live.
Used to give a quick visual sense of how well the model performs on video
rather than only single images.
"""
import os
import cv2

from services.yolo_inference import annotate_frame

def generate_annotated_stream(video_path, conf=None, loop=True, model_path=None):
    """
    Generator that yields a multipart/x-mixed-replace MJPEG byte stream of a
    video file with YOLO detections drawn on every frame.

    Args:
        video_path (str): Absolute path to a local video file.
        conf (float, optional): Confidence threshold override for inference.
        loop (bool): Whether to restart from the first frame after the last one.
        model_path (str, optional): Weights to run. Defaults to the
                                     project's configured model.

    Yields:
        bytes: Encoded multipart HTTP chunks, each containing one JPEG frame.
    """
    capture = cv2.VideoCapture(video_path)
    if not capture.isOpened():
        return

    try:
        while True:
            success, frame = capture.read()
            if not success:
                if loop:
                    capture.set(cv2.CAP_PROP_POS_FRAMES, 0)
                    continue
                break

            try:
                frame = annotate_frame(frame, conf=conf, model_path=model_path)
            except Exception as e:
                # If inference fails on a frame, fall back to showing it raw
                # rather than killing the whole stream.
                print(f"Error annotating video frame: {e}")

            ok, buffer = cv2.imencode('.jpg', frame)
            if not ok:
                continue

            yield (
                b'--frame\r\n'
                b'Content-Type: image/jpeg\r\n\r\n' + buffer.tobytes() + b'\r\n'
            )
    finally:
        capture.release()

def get_video_info(video_path):
    """
    Reads basic metadata (resolution, fps, frame count) from a local video file
    without decoding any frames, used to validate the file before streaming.

    Args:
        video_path (str): Absolute path to a local video file.

    Returns:
        dict or None: {'width', 'height', 'fps', 'frame_count'} or None if the
                       file can't be opened as a video.
    """
    if not video_path or not os.path.isfile(video_path):
        return None

    capture = cv2.VideoCapture(video_path)
    if not capture.isOpened():
        capture.release()
        return None

    info = {
        'width': int(capture.get(cv2.CAP_PROP_FRAME_WIDTH)),
        'height': int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT)),
        'fps': capture.get(cv2.CAP_PROP_FPS),
        'frame_count': int(capture.get(cv2.CAP_PROP_FRAME_COUNT)),
    }
    capture.release()

    if info['width'] == 0 or info['height'] == 0:
        return None
    return info
