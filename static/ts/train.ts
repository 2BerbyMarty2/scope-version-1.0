// Train page: kicks off a background fine-tuning run and polls its status.

import { showToast } from './base.js';

const projectId: string = SCOPE_PROJECT_ID!;

declare global {
    // eslint-disable-next-line no-var
    var SCOPE_TRAIN_CLASS_LABELS: string[];
}

interface StartTrainResponse {
    success: boolean;
    error?: string;
}

type TrainStatusState = 'idle' | 'running' | 'completed' | 'error';

interface EpochPoint {
    epoch: number;
    precision?: number;
    recall?: number;
    mAP50?: number;
    'mAP50-95'?: number;
    box_loss?: number;
    cls_loss?: number;
}

interface TrainStatusResponse {
    status: TrainStatusState;
    message: string;
    epoch: number;
    total_epochs: number;
    output_path: string | null;
    report_dir: string | null;
    metrics: Record<string, number> | null;
    history: EpochPoint[];
}

interface PickResponse {
    success: boolean;
    path?: string;
    canceled?: boolean;
    error?: string;
}

interface DatasetSummary {
    total_images: number;
    annotated_images: number;
    class_counts: Record<string, number>;
}

let pollTimer: ReturnType<typeof setInterval> | null = null;

function inputValue(id: string): string {
    return (document.getElementById(id) as HTMLInputElement).value.trim();
}

document.getElementById('trainForm')?.addEventListener('submit', (e: SubmitEvent) => {
    e.preventDefault();
    startTraining();
});

// Rebuilds the Dataset Readiness card's counts/chips from a fresh summary -
// mirrors the server-rendered markup in train.html so it looks identical
// whether it came from Jinja on page load or this refresh.
function renderDatasetSummary(summary: DatasetSummary): void {
    const countsEl = document.getElementById('dataset-summary-counts');
    const chipsEl = document.getElementById('dataset-summary-chips');
    if (!countsEl || !chipsEl) return;

    const low = summary.total_images > 0 && summary.annotated_images < 10;
    countsEl.innerHTML = `<span style="color: ${low ? 'var(--danger-color)' : 'var(--text-muted)'}; font-weight: ${low ? '600' : '400'};">`
        + `${summary.annotated_images} of ${summary.total_images} images annotated`
        + (low ? ' &mdash; fewer than 10 annotated images; training may fail or produce a poor model.' : '')
        + `</span>`;

    const chips: string[] = [];
    for (const [label, count] of Object.entries(summary.class_counts)) {
        chips.push(`<span class="chip">${label}: ${count}</span>`);
    }
    for (const label of SCOPE_TRAIN_CLASS_LABELS || []) {
        if (!(label in summary.class_counts)) {
            chips.push(`<span class="chip chip-danger" title="No annotated examples for this class yet">${label}: 0</span>`);
        }
    }
    chipsEl.innerHTML = chips.join('');
}

async function refreshDatasetSummary(folder: string): Promise<void> {
    try {
        const res = await fetch(`/api/project/${projectId}/dataset_summary/?folder=${encodeURIComponent(folder)}`);
        const data: DatasetSummary = await res.json();
        renderDatasetSummary(data);
    } catch (e) {
        // Non-critical - the card just keeps its last known state.
    }
}

// Native folder pickers for Dataset Folder / Save Location - no manual path typing.
document.querySelectorAll<HTMLButtonElement>('[data-browse="folder"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
        const targetId = btn.dataset.target!;
        const input = document.getElementById(targetId) as HTMLInputElement;

        btn.disabled = true;
        try {
            const res = await fetch('/api/pick_folder/', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ initial_dir: input.value.trim() || undefined }),
            });
            const data: PickResponse = await res.json();
            if (data.success && data.path) {
                input.value = data.path;
                if (targetId === 'dataset_folder') {
                    refreshDatasetSummary(data.path);
                }
            } else if (!data.canceled) {
                showToast(data.error || 'Could not open folder picker', true);
            }
        } catch (e) {
            showToast('Network error opening folder picker', true);
        } finally {
            btn.disabled = false;
        }
    });
});

async function startTraining(): Promise<void> {
    const btn = document.getElementById('btnTrain') as HTMLButtonElement;
    const status = document.getElementById('trainStatus') as HTMLDivElement;

    const payload = {
        new_model_name: inputValue('new_model_name'),
        save_location: inputValue('save_location'),
        dataset_folder: inputValue('dataset_folder'),
        base_model_path: inputValue('base_model'),
        epochs: parseInt((document.getElementById('epochs') as HTMLInputElement).value, 10),
        imgsz: parseInt(inputValue('imgsz'), 10),
        batch: parseInt(inputValue('batch'), 10),
        device: inputValue('device'),
        optimizer: inputValue('optimizer'),
        val_split: parseFloat(inputValue('val_split')),
    };

    btn.disabled = true;
    btn.textContent = 'Starting...';
    status.style.display = 'block';
    status.className = 'alert alert-mono mt-4';
    status.innerHTML = 'Requesting training run...';

    try {
        const res = await fetch(`/api/project/${projectId}/train/`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const data: StartTrainResponse = await res.json();

        if (!data.success) {
            status.className = 'alert alert-mono alert-danger mt-4';
            status.innerHTML = `<span class="alert-title">Failed to Start</span>${data.error}`;
            showToast('Could not start training', true);
            btn.disabled = false;
            btn.textContent = 'Start Training';
            return;
        }

        btn.textContent = 'Training in progress...';
        pollTimer = setInterval(pollStatus, 2000);
        pollStatus();
    } catch (e) {
        console.error(e);
        status.className = 'alert alert-mono alert-danger mt-4';
        status.innerHTML = '<span class="alert-title">Network Error</span>Server unreachable.';
        btn.disabled = false;
        btn.textContent = 'Start Training';
    }
}

// --- Live progress chart: per-epoch loss/metric lines, each independently
// normalized to the plot height since losses and mAP live on very different
// scales - the point is trend, not a shared axis. ---

const CHART_SERIES: { key: keyof EpochPoint; label: string; color: string }[] = [
    { key: 'box_loss', label: 'Box Loss', color: '#ff453a' },
    { key: 'cls_loss', label: 'Cls Loss', color: '#ff9f0a' },
    { key: 'mAP50', label: 'mAP50', color: '#30d158' },
];

function renderChart(history: EpochPoint[]): void {
    const canvas = document.getElementById('trainChart') as HTMLCanvasElement | null;
    const wrap = document.getElementById('trainChartWrap') as HTMLDivElement | null;
    if (!canvas || !wrap || history.length === 0) return;
    wrap.style.display = 'block';

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const cssWidth = canvas.clientWidth || 600;
    const cssHeight = 200;
    canvas.width = cssWidth * dpr;
    canvas.height = cssHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    const padding = { top: 10, right: 10, bottom: 22, left: 10 };
    const plotW = cssWidth - padding.left - padding.right;
    const plotH = cssHeight - padding.top - padding.bottom;

    const activeSeries = CHART_SERIES.filter((s) => history.some((p) => p[s.key] !== undefined));
    if (activeSeries.length === 0) return;

    activeSeries.forEach((series) => {
        const values = history
            .map((p) => p[series.key])
            .filter((v): v is number => v !== undefined);
        if (values.length < 2) return;

        const min = Math.min(...values);
        const max = Math.max(...values);
        const range = max - min || 1;

        ctx.beginPath();
        ctx.strokeStyle = series.color;
        ctx.lineWidth = 1.5;
        let started = false;
        history.forEach((p, i) => {
            const v = p[series.key];
            if (v === undefined) return;
            const x = padding.left + (i / (history.length - 1)) * plotW;
            const y = padding.top + plotH - ((v - min) / range) * plotH;
            if (!started) {
                ctx.moveTo(x, y);
                started = true;
            } else {
                ctx.lineTo(x, y);
            }
        });
        ctx.stroke();
    });

    // Legend
    const legendColor = getComputedStyle(document.body).color || '#888888';
    let legendX = padding.left;
    ctx.font = '10px monospace';
    activeSeries.forEach((series) => {
        ctx.fillStyle = series.color;
        ctx.fillRect(legendX, cssHeight - 14, 8, 8);
        ctx.fillStyle = legendColor;
        ctx.fillText(series.label, legendX + 12, cssHeight - 6);
        legendX += ctx.measureText(series.label).width + 34;
    });
}

// Renders the completed run's diagnostic plots (Ultralytics' results.png /
// confusion_matrix.png) as actual images instead of just naming their folder.
function renderReportImages(reportDir: string | null): void {
    const wrap = document.getElementById('trainReportImages') as HTMLDivElement | null;
    if (!wrap) return;
    if (!reportDir) {
        wrap.style.display = 'none';
        wrap.innerHTML = '';
        return;
    }
    const cacheBust = Date.now();
    const files = ['results.png', 'confusion_matrix.png'];
    wrap.innerHTML = files
        .map((f) => `<div style="flex:1; min-width:240px;"><img src="/api/training_report_image/?dir=${encodeURIComponent(reportDir)}&f=${f}&t=${cacheBust}" style="width:100%; border-radius: var(--radius); border:1px solid var(--border-color); display:block;" alt="${f}" onerror="this.parentElement.style.display='none'"></div>`)
        .join('');
    wrap.style.display = 'flex';
}

const METRIC_LABELS: Record<string, string> = {
    'mAP50': 'mAP50', 'mAP50-95': 'mAP50-95', precision: 'Precision', recall: 'Recall',
};

function formatCompletion(data: TrainStatusResponse): string {
    let html = `Saved to: ${data.output_path}`;
    if (data.metrics) {
        const parts = Object.entries(METRIC_LABELS)
            .filter(([key]) => data.metrics![key] !== undefined)
            .map(([key, label]) => `${label} ${data.metrics![key].toFixed(3)}`);
        if (parts.length) {
            html += `<br>${parts.join(' &middot; ')}`;
        }
    }
    if (data.report_dir) {
        html += `<br><span style="color: var(--text-muted);">Diagnostic plots: ${data.report_dir}</span>`;
    }
    return html;
}

async function pollStatus(): Promise<void> {
    const btn = document.getElementById('btnTrain') as HTMLButtonElement;
    const status = document.getElementById('trainStatus') as HTMLDivElement;

    try {
        const res = await fetch(`/api/project/${projectId}/train_status/`);
        const data: TrainStatusResponse = await res.json();
        status.style.display = 'block';
        if (data.history && data.history.length > 0) renderChart(data.history);

        if (data.status === 'running') {
            status.className = 'alert alert-mono mt-4';
            const pct = data.total_epochs ? Math.round((data.epoch / data.total_epochs) * 100) : 0;
            status.innerHTML = `<span class="alert-title">Training (${pct}%)</span>${data.message}<div class="progress-bar"><div class="progress-bar-fill" style="width:${pct}%;"></div></div>`;
        } else if (data.status === 'completed') {
            if (pollTimer !== null) clearInterval(pollTimer);
            status.className = 'alert alert-mono alert-success mt-4';
            status.innerHTML = `<span class="alert-title">Training Complete</span>${formatCompletion(data)}`;
            renderReportImages(data.report_dir);
            showToast('Training complete');
            btn.disabled = false;
            btn.textContent = 'Start Training';
            // Refresh so the Training History table below picks up this run.
            setTimeout(() => location.reload(), 1800);
        } else if (data.status === 'error') {
            if (pollTimer !== null) clearInterval(pollTimer);
            status.className = 'alert alert-mono alert-danger mt-4';
            status.innerHTML = `<span class="alert-title">Training Failed</span>${data.message}`;
            showToast('Training failed', true);
            btn.disabled = false;
            btn.textContent = 'Start Training';
        }
    } catch (e) {
        console.error(e);
    }
}

// Resume polling if a training run is already in progress on page load.
(async function resumeIfRunning(): Promise<void> {
    const btn = document.getElementById('btnTrain') as HTMLButtonElement | null;
    if (!btn) return;
    try {
        const res = await fetch(`/api/project/${projectId}/train_status/`);
        const data: TrainStatusResponse = await res.json();
        if (data.status === 'running') {
            btn.disabled = true;
            btn.textContent = 'Training in progress...';
            pollTimer = setInterval(pollStatus, 2000);
            pollStatus();
        }
    } catch (e) {
        // ignore on initial load
    }
})();
