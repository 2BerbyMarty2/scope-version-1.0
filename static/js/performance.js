// Check Performance page: re-runs detection on every dataset image on demand.
import { showToast } from './base.js';
(function setupRefreshButton() {
    const btn = document.getElementById('btnRefresh');
    btn?.addEventListener('click', () => {
        const cacheBust = Date.now();
        document.querySelectorAll('#perfGrid img').forEach((img) => {
            const filename = img.dataset.filename ?? '';
            img.src = `/api/annotated_image_serve/?f=${encodeURIComponent(filename)}&t=${cacheBust}`;
        });
        showToast('Re-running detection on all images');
    });
})();
//# sourceMappingURL=performance.js.map