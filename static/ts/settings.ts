// Settings page: reads the form and persists it via the settings API.

import { showToast } from './base.js';

interface SettingsPayload {
    selected_dataset_folder: string;
    export_location: string;
    selected_video_path: string;
    class_labels: string[];
    image_size: number;
    export_format: string;
    confidence_threshold: number;
}

interface SettingsResponse {
    success: boolean;
    error?: string;
}

function inputValue(id: string): string {
    return (document.getElementById(id) as HTMLInputElement).value.trim();
}

document.getElementById('settingsForm')?.addEventListener('submit', (e: SubmitEvent) => {
    e.preventDefault();
    saveSettings();
});

async function saveSettings(): Promise<void> {
    const btn = document.getElementById('saveBtn') as HTMLButtonElement;
    btn.textContent = 'Saving Changes...';
    btn.disabled = true;

    const folder = inputValue('selected_dataset_folder');
    const exportLocation = inputValue('export_location');
    const videoPath = inputValue('selected_video_path');
    const labelsStr = inputValue('class_labels');
    const labels = labelsStr.split(',').map((s) => s.trim()).filter((s) => s.length > 0);
    const imageSize = parseInt(inputValue('image_size'), 10);
    const confThreshold = parseFloat(inputValue('confidence_threshold'));

    const payload: SettingsPayload = {
        selected_dataset_folder: folder,
        export_location: exportLocation,
        selected_video_path: videoPath,
        class_labels: labels,
        image_size: imageSize,
        export_format: 'YOLO',
        confidence_threshold: confThreshold,
    };

    try {
        const res = await fetch('/api/settings/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const data: SettingsResponse = await res.json();

        if (data.success) {
            showToast('Settings saved successfully');
        } else {
            showToast('Failed to save settings: ' + data.error, true);
        }
    } catch (e) {
        console.error(e);
        showToast('Network error while saving', true);
    } finally {
        btn.textContent = 'Save Configuration';
        btn.disabled = false;
    }
}
