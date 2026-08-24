// Train page: kicks off a background fine-tuning run and polls its status.

import { showToast } from './base.js';

interface StartTrainResponse {
    success: boolean;
    error?: string;
}

type TrainStatusState = 'idle' | 'running' | 'completed' | 'error';

interface TrainStatusResponse {
    status: TrainStatusState;
    message: string;
    epoch: number;
    total_epochs: number;
    output_path: string | null;
}

let pollTimer: ReturnType<typeof setInterval> | null = null;

function inputValue(id: string): string {
    return (document.getElementById(id) as HTMLInputElement).value.trim();
}

document.getElementById('trainForm')?.addEventListener('submit', (e: SubmitEvent) => {
    e.preventDefault();
    startTraining();
});

async function startTraining(): Promise<void> {
    const btn = document.getElementById('btnTrain') as HTMLButtonElement;
    const status = document.getElementById('trainStatus') as HTMLDivElement;

    const payload = {
        new_model_name: inputValue('new_model_name'),
        save_location: inputValue('save_location'),
        epochs: parseInt((document.getElementById('epochs') as HTMLInputElement).value, 10),
    };

    btn.disabled = true;
    btn.textContent = 'Starting...';
    status.style.display = 'block';
    status.className = 'alert alert-mono mt-4';
    status.innerHTML = 'Requesting training run...';

    try {
        const res = await fetch('/api/train/', {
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

async function pollStatus(): Promise<void> {
    const btn = document.getElementById('btnTrain') as HTMLButtonElement;
    const status = document.getElementById('trainStatus') as HTMLDivElement;

    try {
        const res = await fetch('/api/train_status/');
        const data: TrainStatusResponse = await res.json();
        status.style.display = 'block';

        if (data.status === 'running') {
            status.className = 'alert alert-mono mt-4';
            const pct = data.total_epochs ? Math.round((data.epoch / data.total_epochs) * 100) : 0;
            status.innerHTML = `<span class="alert-title">Training (${pct}%)</span>${data.message}<div class="progress-bar"><div class="progress-bar-fill" style="width:${pct}%;"></div></div>`;
        } else if (data.status === 'completed') {
            if (pollTimer !== null) clearInterval(pollTimer);
            status.className = 'alert alert-mono alert-success mt-4';
            status.innerHTML = `<span class="alert-title">Training Complete</span>Saved to: ${data.output_path}`;
            showToast('Training complete');
            btn.disabled = false;
            btn.textContent = 'Start Training';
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
        const res = await fetch('/api/train_status/');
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
