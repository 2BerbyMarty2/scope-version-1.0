// Video page: starts/stops the live MJPEG detection feed.
import { showToast } from './base.js';
(function setupVideoControls() {
    const feed = document.getElementById('videoFeed');
    const btnStart = document.getElementById('btnStart');
    const btnStop = document.getElementById('btnStop');
    if (!feed || !btnStart || !btnStop)
        return;
    function startStream() {
        feed.src = '/api/video_feed/?t=' + Date.now();
        btnStart.disabled = true;
        btnStop.disabled = false;
    }
    function stopStream() {
        feed.removeAttribute('src');
        btnStart.disabled = false;
        btnStop.disabled = true;
    }
    btnStart.addEventListener('click', startStream);
    btnStop.addEventListener('click', stopStream);
    feed.addEventListener('error', () => {
        if (feed.getAttribute('src')) {
            showToast('Video stream error - check the server logs', true);
            stopStream();
        }
    });
})();
//# sourceMappingURL=video.js.map