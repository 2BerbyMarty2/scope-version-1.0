// Dashboard page: dataset export, and the combined model-performance panel
// (dataset image gallery or live video, run through a user-selectable model).

import { showToast } from './base.js';

const projectId: string = SCOPE_PROJECT_ID!;

interface ExportResponse {
    success: boolean;
    count?: number;
    export_dir?: string;
    error?: string;
}

interface ActiveModelResponse {
    success: boolean;
    error?: string;
}

interface PickResponse {
    success: boolean;
    path?: string;
    canceled?: boolean;
    error?: string;
}

// Saves a partial settings update without clobbering unrelated keys -
// the settings POST overwrites the whole project record with whatever body it gets.
async function patchSettings(patch: Record<string, unknown>): Promise<boolean> {
    try {
        const current = await (await fetch(`/api/project/${projectId}/settings/`)).json();
        Object.assign(current, patch);
        const res = await fetch(`/api/project/${projectId}/settings/`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(current),
        });
        const data: { success: boolean } = await res.json();
        return !!data.success;
    } catch (e) {
        return false;
    }
}

// --- Video File path (Model Performance section) ---

(function setupVideoPathBrowser(): void {
    const browseBtn = document.getElementById('btnBrowseVideoPath') as HTMLButtonElement | null;
    const clearBtn = document.getElementById('btnClearVideoPath') as HTMLButtonElement | null;
    const input = document.getElementById('dashboard_video_path') as HTMLInputElement | null;
    if (!browseBtn || !clearBtn || !input) return;

    async function save(path: string): Promise<void> {
        const success = await patchSettings({ selected_video_path: path });
        if (success) {
            // Reload: the Video panel's gating (configured / opens OK / info
            // shown) is computed server-side from the video file itself.
            location.reload();
        } else {
            showToast('Failed to save video path', true);
        }
    }

    browseBtn.addEventListener('click', async () => {
        browseBtn.disabled = true;
        try {
            const res = await fetch('/api/pick_video_file/', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ initial_dir: input.value.trim() || undefined }),
            });
            const data: PickResponse = await res.json();
            if (data.success && data.path) {
                await save(data.path);
            } else if (!data.canceled) {
                showToast(data.error || 'Could not open file picker', true);
            }
        } catch (e) {
            showToast('Network error opening file picker', true);
        } finally {
            browseBtn.disabled = false;
        }
    });

    clearBtn.addEventListener('click', () => save(''));
})();

// --- YOLO export ---

(function setupExportButton(): void {
    const btn = document.getElementById('btnExport') as HTMLButtonElement | null;
    const status = document.getElementById('exportStatus') as HTMLDivElement | null;
    if (!btn || !status) return;

    btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = 'Exporting Dataset...';
        status.style.display = 'none';

        try {
            const res = await fetch(`/api/project/${projectId}/export/`, { method: 'POST' });
            const data: ExportResponse = await res.json();

            status.style.display = 'block';
            if (data.success) {
                status.className = 'alert alert-mono alert-success mt-4';
                status.innerHTML = `<span class="alert-title">Export Success</span>Count: ${data.count} images<br>Output: ${data.export_dir}`;
                showToast('Dataset exported successfully');
            } else {
                status.className = 'alert alert-mono alert-danger mt-4';
                status.innerHTML = `<span class="alert-title">Export Failed</span>${data.error}`;
                showToast('Export failed', true);
            }
        } catch (err) {
            console.error(err);
            status.style.display = 'block';
            status.className = 'alert alert-mono alert-danger mt-4';
            status.innerHTML = `<span class="alert-title">Network Error</span>Server unreachable.`;
            showToast('Network error during export', true);
        } finally {
            btn.disabled = false;
            btn.textContent = 'Export to YOLO Format';
        }
    });
})();

// --- Model Performance: source toggle, model selection, image re-run, video stream ---

(function setupModelPerformance(): void {
    const btnSourceImages = document.getElementById('btnSourceImages') as HTMLButtonElement | null;
    const btnSourceVideo = document.getElementById('btnSourceVideo') as HTMLButtonElement | null;
    const panelImages = document.getElementById('panelImages') as HTMLDivElement | null;
    const panelVideo = document.getElementById('panelVideo') as HTMLDivElement | null;
    const btnRefresh = document.getElementById('btnRefresh') as HTMLButtonElement | null;
    const modelSelect = document.getElementById('modelSelect') as HTMLSelectElement | null;
    const feed = document.getElementById('videoFeed') as HTMLImageElement | null;
    const btnStart = document.getElementById('btnStart') as HTMLButtonElement | null;
    const btnStop = document.getElementById('btnStop') as HTMLButtonElement | null;

    function refreshImages(): void {
        const cacheBust = Date.now();
        document.querySelectorAll<HTMLImageElement>('#perfGrid img').forEach((img) => {
            const filename = img.dataset.filename ?? '';
            img.src = `/api/project/${projectId}/annotated_image_serve/?f=${encodeURIComponent(filename)}&t=${cacheBust}`;
        });
    }

    function stopStream(): void {
        if (!feed || !btnStart || !btnStop) return;
        feed.removeAttribute('src');
        btnStart.disabled = false;
        btnStop.disabled = true;
    }

    function startStream(): void {
        if (!feed || !btnStart || !btnStop) return;
        feed.src = `/api/project/${projectId}/video_feed/?t=` + Date.now();
        btnStart.disabled = true;
        btnStop.disabled = false;
    }

    function showImages(): void {
        btnSourceImages?.classList.add('active');
        btnSourceVideo?.classList.remove('active');
        if (panelImages) panelImages.style.display = 'block';
        if (panelVideo) panelVideo.style.display = 'none';
        if (btnRefresh) btnRefresh.style.display = 'inline-flex';
        stopStream();
    }

    function showVideo(): void {
        btnSourceVideo?.classList.add('active');
        btnSourceImages?.classList.remove('active');
        if (panelVideo) panelVideo.style.display = 'block';
        if (panelImages) panelImages.style.display = 'none';
        if (btnRefresh) btnRefresh.style.display = 'none';
    }

    btnSourceImages?.addEventListener('click', showImages);
    btnSourceVideo?.addEventListener('click', showVideo);

    btnRefresh?.addEventListener('click', () => {
        refreshImages();
        showToast('Re-running detection on all images');
    });

    btnStart?.addEventListener('click', startStream);
    btnStop?.addEventListener('click', stopStream);
    feed?.addEventListener('error', () => {
        if (feed.getAttribute('src')) {
            showToast('Video stream error - check the server logs', true);
            stopStream();
        }
    });

    modelSelect?.addEventListener('change', async () => {
        try {
            const res = await fetch(`/api/project/${projectId}/active_model/`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ model_path: modelSelect.value }),
            });
            const data: ActiveModelResponse = await res.json();
            if (!data.success) {
                showToast('Failed to switch model: ' + data.error, true);
                return;
            }
            showToast('Active model updated');
            if (panelImages && panelImages.style.display !== 'none') {
                refreshImages();
            } else if (feed?.getAttribute('src')) {
                startStream();
            }
        } catch (err) {
            console.error(err);
            showToast('Network error while switching model', true);
        }
    });
})();
