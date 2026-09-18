// Projects overview page: create and delete projects.
import { showToast } from './base.js';
(function setupCreateProjectForm() {
    const form = document.getElementById('createProjectForm');
    const nameInput = document.getElementById('project_name');
    const taskTypeSelect = document.getElementById('project_task_type');
    const btn = document.getElementById('btnCreateProject');
    if (!form || !nameInput || !taskTypeSelect || !btn)
        return;
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        btn.disabled = true;
        btn.textContent = 'Creating...';
        try {
            const res = await fetch('/api/projects/', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: nameInput.value.trim(), task_type: taskTypeSelect.value }),
            });
            const data = await res.json();
            if (data.success) {
                location.reload();
            }
            else {
                showToast(data.error || 'Could not create project', true);
                btn.disabled = false;
                btn.textContent = 'Create Project';
            }
        }
        catch (err) {
            console.error(err);
            showToast('Network error while creating project', true);
            btn.disabled = false;
            btn.textContent = 'Create Project';
        }
    });
})();
(function setupDeleteButtons() {
    document.querySelectorAll('[data-delete-project]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const projectId = btn.dataset.deleteProject;
            const projectName = btn.dataset.projectName || 'this project';
            if (!window.confirm(`Delete "${projectName}"? This only removes it from S.C.O.P.E. - its dataset folder and files on disk are left untouched.`)) {
                return;
            }
            btn.disabled = true;
            try {
                const res = await fetch(`/api/projects/${projectId}/`, { method: 'DELETE' });
                const data = await res.json();
                if (data.success) {
                    location.reload();
                }
                else {
                    showToast(data.error || 'Could not delete project', true);
                    btn.disabled = false;
                }
            }
            catch (err) {
                console.error(err);
                showToast('Network error while deleting project', true);
                btn.disabled = false;
            }
        });
    });
})();
//# sourceMappingURL=overview.js.map