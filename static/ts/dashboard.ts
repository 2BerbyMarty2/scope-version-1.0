// Dashboard page: triggers the YOLO dataset export and renders its result.

import { showToast } from './base.js';

interface ExportResponse {
    success: boolean;
    count?: number;
    export_dir?: string;
    error?: string;
}

(function setupExportButton(): void {
    const btn = document.getElementById('btnExport') as HTMLButtonElement | null;
    const status = document.getElementById('exportStatus') as HTMLDivElement | null;
    if (!btn || !status) return;

    btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = 'Exporting Dataset...';
        status.style.display = 'none';

        try {
            const res = await fetch('/api/export/', { method: 'POST' });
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
