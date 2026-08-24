// Video page: starts/stops the live MJPEG detection feed.

import { showToast } from './base.js';

(function setupVideoControls(): void {
    const feed = document.getElementById('videoFeed') as HTMLImageElement | null;
    const btnStart = document.getElementById('btnStart') as HTMLButtonElement | null;
    const btnStop = document.getElementById('btnStop') as HTMLButtonElement | null;
    if (!feed || !btnStart || !btnStop) return;

    function startStream(): void {
        feed!.src = '/api/video_feed/?t=' + Date.now();
        btnStart!.disabled = true;
        btnStop!.disabled = false;
    }

    function stopStream(): void {
        feed!.removeAttribute('src');
        btnStart!.disabled = false;
        btnStop!.disabled = true;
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
